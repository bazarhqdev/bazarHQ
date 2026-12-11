'use client';

import { cn } from './cn';

/** BazarHQ official logo mark, shared by the Web and Android application. */
export function BazarMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/bazarhq-brand-icon.webp"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn('inline-block shrink-0 object-contain', className)}
    />
  );
}

export function BazarLogo({ className, tone = 'dark', subtitle }: { className?: string; tone?: 'dark' | 'light'; subtitle?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <BazarMark />
      <span className="leading-tight">
        <span className={cn('block text-lg font-extrabold tracking-tight', tone === 'dark' ? 'text-navy-900' : 'text-white')}>
          Bazar<span className="text-brand-500">HQ</span>
        </span>
        {subtitle && <span className={cn('block text-[11px] font-semibold', tone === 'dark' ? 'text-ink-muted' : 'text-white/70')}>{subtitle}</span>}
      </span>
    </span>
  );
}
