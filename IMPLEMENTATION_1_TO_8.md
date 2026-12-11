# BazarHQ integrated improvements — workstreams 1–8

Base source snapshot: production commit `8a047d7`.

This package contains one integrated change set. It does not contain `.env` files, Supabase credentials, service-role keys, provider credentials, or Android signing keys.

## Included work

1. **Product management** — clearer Selling Price / Regular Price (MRP) wording, optional SKU input with generated unique `BHQ-XXXXXXXXXX` fallback, NFC normalization on submit, and a shared validation path.
2. **Theme engine** — the public `resolve_store` projection includes the selected theme name/accent; the shared storefront shell uses the selected theme key for distinct Default, Modern, Minimal, Grocery, and Fashion treatments while preserving the merchant brand colour.
3. **Shopping experience** — add-to-cart actions on listing cards and product detail, confirmation/toast and cart count, stock/variant checks, and existing persistent cart store retained.
4. **Payment settings** — honest academic sandbox wording on Web and Android, live-mode remains locked in the UI until provider approval, invalid credentials remain disabled, and an unconfigured provider no longer displays an epoch date.
5. **Test-data management** — migration 017 adds an auditable one-way `is_test` marker. Merchant can mark an academic order with a reason. It is excluded from business dashboards, customer/merchant sales summaries, popularity and delivery CSVs; order/payment/audit records are not deleted and payment state is not changed.
6. **Bangla / Unicode** — bundled Noto Sans Bengali (SIL OFL), global font fallback for Web and Android, Bengali language hints for text inputs, and NFC normalization on submit/validation (not per keystroke, to avoid breaking Gboard/IME composition).
7. **Web–Mobile sync** — store/catalog/stock tables are added to Supabase Realtime publication; merchant clients subscribe to store-scoped changes subject to RLS; data hooks refresh after realtime events and when a tab/WebView regains focus.
8. **Hybrid Android home** — clearer merchant greeting/store state, quick storefront/settings actions, onboarding checklist, pending-order alert, sales/order/product/customer metrics, quick actions, sales trend, low-stock attention and recent orders.

## Apply to the user's repository

The patch is generated against the supplied source snapshot at `8a047d7`.

1. Back up local changes first. Do not use `git reset --hard` or `git clean`.
2. Apply `BazarHQ_Integrated_Improvements_1_to_8.patch` from the repository root:

   ```powershell
   git apply --check --ignore-space-change .\BazarHQ_Integrated_Improvements_1_to_8.patch
   git apply --ignore-space-change .\BazarHQ_Integrated_Improvements_1_to_8.patch
   git diff --check
   ```

3. Review the diff. The new database migration is `supabase/migrations/20261105001700_integrated_quality_improvements.sql`.
4. Run checks from the repository root:

   ```powershell
   npm ci
   npm run typecheck -w @bazarhq/shared
   npm run typecheck -w @bazarhq/ui
   npm run typecheck -w @bazarhq/web
   npm run typecheck -w @bazarhq/mobile
   npm run lint -w @bazarhq/shared
   npm run lint -w @bazarhq/ui
   npm run lint -w @bazarhq/web
   npm run lint -w @bazarhq/mobile
   npm run test -w @bazarhq/shared
   npm run build -w @bazarhq/web
   npm run build -w @bazarhq/mobile
   ```

5. Validate the SQL migration against a local/staging Supabase database and run `npx supabase test db` before applying it to Production. Then deploy migration 017 to the linked project with the project's normal migration release process (`npx supabase db push --linked` only after reviewing the migration list and SQL diff).
6. Deploy the web commit to Vercel Production only after staging verification. For Android, set `VITE_DATA_SOURCE=supabase`, the hosted Supabase URL/public key, and `VITE_PUBLIC_APP_URL=https://bazarhq.vercel.app` in the ignored local production env, then run `npm run cap:sync` and `gradlew assembleDebug` with JDK 21.

## Important behavior / safety

- SKU is optional for the merchant; the database trigger fills a unique SKU if blank. The mock adapter uses the same `BHQ-` prefix and ten-character suffix.
- A test-order marker is intentionally one-way in the application. It does **not** delete an order, payment transaction, COD collection, or audit record, and it does **not** rewrite `payment_status`. This preserves the SRS financial/audit retention rules.
- Do not enable a payment provider with unverified credentials. Sandbox provider access depends on credentials issued by that provider; this patch does not manufacture provider credentials or simulate an official provider approval.
- Realtime visibility remains constrained by Supabase RLS. Android/Web must authenticate to the same hosted project for cross-client updates.
- No automatic Production deployment or remote database change is performed by this package.

## Verification performed while preparing this package

- Patch/diff whitespace check: passed.
- TypeScript/TSX syntax transpilation: 199 files, zero syntax diagnostics.
- Full workspace typecheck, ESLint, unit tests, production builds, PostgreSQL migration execution and device/browser end-to-end tests were **not run here**. Dependency installation could not complete because the npm registry package `zod-validation-error@4.0.2` was not available in the local cache and network installation timed out. Run the commands above in the user's development environment before commit/deploy.
