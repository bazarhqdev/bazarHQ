'use client';

/**
 * Secure, self-service INITIAL TOTP enrollment for already-promoted BazarHQ
 * Super Admins in Production. This route is intentionally accessible before
 * AAL2; it grants NO admin privileges and does not bypass Supabase RLS.
 *
 * Uses a separate sessionStorage key, so enrollment does not interfere with
 * BazarHQ's normal cookie-backed auth/session. No service_role key is used.
 */
import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const STORAGE_KEY = 'bazarhq.admin.initial-totp-enrollment';
type Phase = 'login' | 'ready' | 'pending' | 'show-qr' | 'complete' | 'already';

function isPublicKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  const pieces = key.split('.');
  if (pieces.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(pieces[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
    return payload.role === 'anon';
  } catch { return false; }
}

function getPublicClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (process.env.NEXT_PUBLIC_DATA_SOURCE !== 'supabase' || !url || !key) {
    throw new Error('Production Supabase authentication is not configured.');
  }
  if (!isPublicKey(key)) {
    throw new Error('Unsafe Supabase key configuration.');
  }
  if (typeof window === 'undefined') throw new Error('Open this page in your browser.');
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
      storage: window.sessionStorage,
      storageKey: STORAGE_KEY,
    },
  });
}

export default function AdminTotpSetupPage() {
  const client = useRef<SupabaseClient | null>(null);
  const [phase, setPhase] = useState<Phase>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [factorId, setFactorId] = useState('');
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [showManual, setShowManual] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function withBusy(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await task(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to complete this step.'); }
    finally { setBusy(false); }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await withBusy(async () => {
      const sb = client.current ?? getPublicClient();
      client.current = sb;
      const { data, error: authError } = await sb.auth.signInWithPassword({
        email: email.trim().toLowerCase(), password,
      });
      setPassword('');
      if (authError || !data.user?.id) throw new Error('Email or password is incorrect, or the account cannot sign in.');

      const { data: profile, error: profileError } = await sb.from('profiles')
        .select('role,status')
        .eq('id', data.user.id)
        .maybeSingle();

      if (profileError || profile?.role !== 'super_admin' || profile.status !== 'active') {
        await sb.auth.signOut({ scope: 'local' });
        throw new Error('This account is not approved as an active BazarHQ Super Admin.');
      }

      const { data: factors, error: factorError } = await sb.auth.mfa.listFactors();
      if (factorError) throw new Error('Unable to read the authenticator status. Please retry.');

      if (factors?.totp?.some((f) => f.status === 'verified')) {
        await sb.auth.signOut({ scope: 'local' });
        setPhase('already');
        return;
      }

      const incomplete = (factors?.all ?? [])
        .filter((f) => f.factor_type === 'totp' && f.status !== 'verified')
        .map((f) => f.id);
      setPendingIds(incomplete);
      setPhase(incomplete.length ? 'pending' : 'ready');
    });
  }

  async function beginEnrollment(restartIncomplete: boolean) {
    await withBusy(async () => {
      const sb = client.current;
      if (!sb) throw new Error('Sign in again before setting up TOTP.');
      // Explicit user action only. Never delete a verified factor.
      if (restartIncomplete) {
        for (const id of pendingIds) {
          const { error: removeError } = await sb.auth.mfa.unenroll({ factorId: id });
          if (removeError) throw new Error('Unable to remove an incomplete setup. Contact your platform owner.');
        }
      } else if (pendingIds.length) {
        throw new Error('Restart the previous incomplete setup first.');
      }

      const { data, error: enrollError } = await sb.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'BazarHQ Production Admin',
      });
      if (enrollError || !data?.totp?.qr_code || !data.totp.secret) {
        throw new Error('Unable to start TOTP enrollment. Please retry.');
      }
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setSecret(data.totp.secret);
      setShowManual(false);
      setOtp('');
      setPhase('show-qr');
    });
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{6}$/.test(otp)) { setError('Enter the current 6-digit code.'); return; }
    await withBusy(async () => {
      const sb = client.current;
      if (!sb || !factorId) throw new Error('Start enrollment again.');
      const { error: verifyError } = await sb.auth.mfa.challengeAndVerify({ factorId, code: otp });
      setOtp('');
      if (verifyError) throw new Error('Invalid or expired code. Use the latest code from your authenticator.');
      const { data: aal, error: aalError } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalError || aal?.currentLevel !== 'aal2') {
        throw new Error('Verification succeeded but the AAL2 session could not be confirmed.');
      }
      // A verified factor persists in Supabase Auth, but this temporary
      // enrollment session is immediately closed for least privilege.
      await sb.auth.signOut({ scope: 'local' });
      setQr('');
      setSecret('');
      setFactorId('');
      setPhase('complete');
    });
  }

  async function cancel() {
    const sb = client.current;
    if (sb) await sb.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setQr(''); setSecret(''); setOtp(''); setFactorId(''); setPendingIds([]);
    setPhase('login');
  }

  const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-3 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100';
  const primary = 'w-full rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-5 text-center">
          <div className="text-2xl font-extrabold text-slate-900">Bazar<span className="text-emerald-600">HQ</span></div>
          <p className="mt-1 text-sm font-medium text-slate-600">Super Admin — first-time authenticator setup</p>
        </div>

        {error && <div className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert">{error}</div>}

        {phase === 'login' && (
          <>
            <p className="mb-5 text-sm text-slate-600">Available only for an existing active Super Admin account that has not enrolled TOTP yet. Use your own email and password.</p>
            <form className="space-y-4" onSubmit={(e) => { void signIn(e); }}>
              <label className="block text-sm font-semibold text-slate-800">Admin email
                <input className={`${input} mt-1`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
              </label>
              <label className="block text-sm font-semibold text-slate-800">Password
                <input className={`${input} mt-1`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
              </label>
              <button className={primary} type="submit" disabled={busy}> {busy ? 'Checking account…' : 'Verify account'} </button>
            </form>
          </>
        )}

        {phase === 'ready' && (
          <div className="space-y-4 text-sm text-slate-700">
            <p>Account verified. You can now securely connect Google Authenticator, Microsoft Authenticator, or another TOTP app.</p>
            <button className={primary} type="button" disabled={busy} onClick={() => { void beginEnrollment(false); }}>Generate private QR code</button>
          </div>
        )}

        {phase === 'pending' && (
          <div className="space-y-4 text-sm text-slate-700">
            <p>An <strong>incomplete TOTP enrollment</strong> exists for this account. This can happen if setup was interrupted.</p>
            <p>Restarting will delete only unverified factors. Existing verified factors are never removed.</p>
            <button className={primary} type="button" disabled={busy} onClick={() => {
              if (window.confirm('Replace incomplete (unverified) TOTP enrollment?')) void beginEnrollment(true);
            }}>Restart incomplete setup</button>
          </div>
        )}

        {phase === 'show-qr' && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">Scan this QR using your own Authenticator app. Never share the QR or setup key.</p>
            {/* Supabase returns a data: SVG URI, not a remote image URL. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="Private TOTP enrollment QR code" className="mx-auto h-52 w-52 max-w-full rounded-lg border border-slate-200 bg-white p-2" />
            <details onToggle={(e) => setShowManual(e.currentTarget.open)} className="rounded-lg border border-slate-200 p-3 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-800">Cannot scan? Enter setup key manually</summary>
              {showManual && <div className="mt-3 break-all rounded bg-slate-100 p-2 font-mono text-xs text-slate-900" aria-label="Private authenticator setup key">{secret}</div>}
              <p className="mt-2 text-xs text-slate-600">Account: BazarHQ Production Admin · Type: Time-based</p>
            </details>
            <form onSubmit={(e) => { void verify(e); }} className="space-y-3">
              <label className="block text-sm font-semibold text-slate-800">6-digit authenticator code
                <input className={`${input} mt-1 text-center font-mono text-xl tracking-widest`} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} required />
              </label>
              <button className={primary} type="submit" disabled={busy || otp.length !== 6}>{busy ? 'Verifying…' : 'Verify & enable TOTP'}</button>
            </form>
          </div>
        )}

        {phase === 'complete' && (
          <div className="space-y-4 text-center">
            <p className="font-semibold text-emerald-700">Authenticator verified. Your Production Admin account is now MFA-enabled (AAL2).</p>
            <p className="text-sm text-slate-600">The temporary setup session was signed out. Sign in through the regular Admin page with email, password and the new authenticator code.</p>
            <Link className="block rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white" href="/admin/login">Go to Admin Login</Link>
          </div>
        )}

        {phase === 'already' && (
          <div className="space-y-4 text-center">
            <p className="font-semibold text-slate-900">A verified Authenticator already exists for this account. No changes were made.</p>
            <Link className="block rounded-lg bg-slate-900 px-4 py-3 font-semibold text-white" href="/admin/login">Go to Admin Login</Link>
          </div>
        )}

        {phase !== 'complete' && phase !== 'already' && phase !== 'login' && (
          <button type="button" onClick={() => { void cancel(); }} className="mt-5 w-full text-sm font-semibold text-slate-500 underline hover:text-slate-700">Cancel and sign out</button>
        )}
        <p className="mt-6 text-center text-xs text-slate-500">BazarHQ · HTTPS only · No admin permissions before MFA verification</p>
      </div>
    </main>
  );
}
