# Phase F12 — Complete Security & Production-Readiness Audit

**Project:** Vasudhaiva / Gurughantaal  
**Supabase Project:** `wsxlrjqxtbrvhzwothlr` (`ap-south-1`, PostgreSQL 17)  
**Audit Date:** 2026-12-12  
**Overall Readiness:** **PARTIAL / PRE-LAUNCH READY** *(Zero CRITICAL or HIGH code/database vulnerabilities remain. Production launch remains **BLOCKED** on owner-managed live credentials, Supabase Dashboard Auth/backup toggles, and test-data cleanup — intentionally deferred until F13+.)*

---

## 1. Section Status Summary

| Section | Scope | Status | Notes |
| --- | --- | --- | --- |
| 1. Existing Work & Architecture | `PROGRESS.md`, F1–F11 audits, migrations, auth, APIs | **PASS** | Full codebase & migration history reviewed |
| 2. Authentication & Authorization | Role separation, admin actions, sessions, open redirects | **PARTIAL** | Code/RBAC **PASS**; Supabase `auth_leaked_password_protection` disabled in Dashboard |
| 3. Database & Supabase Security | 35-table RLS, grants, `SECURITY DEFINER`, storage, advisors | **PASS** | Hardened via `202612120003_phase_f12_security_hardening.sql` |
| 4. API & Application Security | Validation, XSS/SQLi, CSRF, rate limits, webhooks, headers | **PASS** | `safeJsonLd` & order-number normalization applied; CSP nonce noted as Medium |
| 5. Commerce Integrity | Server-authoritative pricing, GST, coupons, stock, refunds | **PASS** | Verified via SQL/Vitest/Playwright regression suites |
| 6. Production Configuration | Env vars, Razorpay/Resend safeguards, PITR backups, seed state | **BLOCKED** | Live Razorpay, Resend, GSTIN, production URL & PITR await owner setup |
| 7. Security Testing | Lint, typecheck, Vitest, npm audit, build, Playwright, advisors | **PASS** | All automated checks passed after final edit |

---

## 2. Detailed Audit Findings

### CRITICAL (0)
None identified.

### HIGH (0)
None identified.

### MEDIUM (2)

1. **Supabase Auth Leaked Password Protection Disabled (`auth_leaked_password_protection`)**
   - **Evidence:** `supabase_mcp` `get_advisors(type: "security")` reports `WARN` (`auth_leaked_password_protection`).
   - **Impact:** Users can register or reset passwords using compromised credentials present in HaveIBeenPwned breach corpora.
   - **Remediation (Manual — Supabase Dashboard):**
     1. Open Supabase Dashboard for project `wsxlrjqxtbrvhzwothlr`.
     2. Navigate to **Authentication -> Providers -> Email** (or **Authentication -> Security**).
     3. Enable **Prevent use of leaked passwords (HaveIBeenPwned)**.
     4. Verify by re-running `get_advisors(type: "security")`.

2. **CSP `script-src` Allows `'unsafe-inline'` (`next.config.ts:7`)**
   - **Evidence:** Live `GET /` response header:
     `Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' https://checkout.razorpay.com; ...`
   - **Impact:** `'unsafe-inline'` weakens XSS defense-in-depth if an injection sink were ever introduced.
   - **Remediation (Planned Architectural Hardening):** Next.js App Router inline hydration scripts require per-request cryptographic nonces generated in `src/proxy.ts` (`x-nonce`) with dynamic rendering. Retained `'unsafe-inline'` for F12 to avoid breaking static/hydration behavior; schedule nonce-based CSP migration prior to or alongside production hardening.

### LOW (4)

1. **Mutable `search_path` and Over-Broad `EXECUTE` on Internal `SECURITY DEFINER` Functions — REMEDIATED**
   - **Evidence:** Pre-fix `get_advisors(type: "security")` flagged `function_search_path_mutable` on `public.set_updated_at`, `public.next_order_number`, and `public._infer_indian_state_from_pin`, plus `anon`/`authenticated` `EXECUTE` on `public._resolve_shipping_rule(text, text)` and `public.trg_sync_low_stock_on_movement()`.
   - **Fix Applied:** Added [202612120003_phase_f12_security_hardening.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612120003_phase_f12_security_hardening.sql) and applied to hosted Supabase (`phase_f12_security_hardening`), pinning `search_path = public` and revoking `PUBLIC`, `anon`, and `authenticated` `EXECUTE` on both internal functions.
   - **Post-Fix Verification:** Re-ran `get_advisors(type: "security")`: `function_search_path_mutable` dropped from `3` to `0`; `anon_security_definer_function_executable` dropped from `9` to `7`; `authenticated_security_definer_function_executable` dropped from `29` to `27`.

2. **JSON-LD `dangerouslySetInnerHTML` Without `<` Escaping — REMEDIATED**
   - **Evidence:** [page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/(store)/page.tsx#L94-L97) and [products/[slug]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/(store)/products/[slug]/page.tsx#L101-L105) serialized JSON-LD with raw `JSON.stringify()`.
   - **Fix Applied:** Added `safeJsonLd()` in [utils.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/utils.ts) (`JSON.stringify(value).replace(/</g, "\\u003c")`) and updated both pages. Covered by [phase-f12-security.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f12-security.test.ts).

3. **Order Lookup API Case/Whitespace Normalization — REMEDIATED**
   - **Evidence:** `GET /api/orders/[orderNumber]` ([route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/route.ts)) passed `orderNumber` directly to `getOrderForAccess`, unlike `cancel/route.ts` and `invoice/route.ts` which normalize `.trim().toUpperCase()`.
   - **Fix Applied:** Normalized `orderNumber.trim().toUpperCase()` in `GET /api/orders/[orderNumber]`.

4. **Migration History Drift (`202612120002_phase_f8_inventory_management.sql`)**
   - **Evidence:** Hosted `supabase_migrations.schema_migrations` lists `20261212062624` (`phase_f7_payments_notifications`) followed by `phase_f12_security_hardening`, while Phase F8 objects (`low_stock_alerts`, `admin_acknowledge_low_stock_alert`, `admin_set_stock_level`) are present in `public` (applied via `execute_sql` during F8).
   - **Impact:** `supabase db push` or automated migration runners could attempt to re-apply `202612120002` unless recorded.
   - **Remediation:** Before using `supabase db push` in CI/CD against the hosted project, reconcile the migration history table or use `supabase migration repair --status applied` for the F8 version.

### INFORMATIONAL (2)

1. **`citext` Extension in `public` (`extension_in_public`) & `checkout_idempotency` No-Policy Info (`rls_enabled_no_policy`)**
   - `checkout_idempotency` has `rowsecurity = true` with all privileges revoked from `anon` and `authenticated`; intentional service-role/RPC-only isolation.
   - `citext` in `public` is pre-existing from initial schema (`202612040001`).

2. **Pre-Launch Operational & Environment Readiness (Blocked by Design)**
   - `.env.local` currently has `NEXT_PUBLIC_APP_URL=http://localhost:3001`, empty Razorpay keys (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`), empty Resend keys (`RESEND_API_KEY`, `EMAIL_FROM`, `BUSINESS_NOTIFICATION_EMAIL`), and empty business contact/social vars.
   - Hosted database currently contains `13` products, `16` variants, `1` order, `4` shipping zones, and `12` `auth.users` / `user_roles` rows from development/E2E verification.
   - **Owner Pre-Launch Checklist:**
     1. Clean/archive test orders, test products, and test E2E user accounts before launch.
     2. Enable Supabase automated daily backups and Point-in-Time Recovery (PITR).
     3. Configure production `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`, `CONTACT_RATE_LIMIT_SECRET`, Razorpay live keys + webhook secret, Resend domain-verified sender, and merchant GSTIN / seller state.
     4. Schedule external cron triggers for `POST /api/cron/release-reservations` and `POST /api/internal/reconcile-payments` with `Authorization: Bearer <CRON_SECRET>`.

---

## 3. Verification Evidence

### Authentication, Authorization & Session Controls
- `src/proxy.ts` enforces `supabase.auth.getUser()` on `/account/*` and `/admin/*`, redirecting unauthenticated requests to `/login?next=...`.
- `src/app/admin/layout.tsx` and every exported server action in `src/app/admin/actions.ts` enforce `requireStaffClient()` or `requireAdminClient()` (`user_roles` server-side lookup).
- `updateCustomerRoleAction` blocks self-role modification (`userId === context.user.id`) and prevents revoking the last `admin`.
- `safeRedirectPath()` blocks `//`, `/\`, `/%2f`, `/%5c`, and control characters across login, signup, `/auth/callback`, and `/auth/confirm`.

### Database & Supabase Controls
- **RLS Coverage:** `35 / 35` tables in `public` have `rowsecurity = true`.
- **No `user_metadata` in RLS:** Verified via `pg_policies` query (`0` policies reference `user_metadata`).
- **Storage Buckets:** `product-images` (`public = true`, 5 MB limit, `image/jpeg|png|webp|avif`, staff-only writes) and `private-documents` (`public = false`, 10 MB limit, `application/pdf`, staff-only `ALL`).
- **Service-Role Isolation:** `createAdminClient()` resides in `src/lib/supabase/public.ts` (`import "server-only"`) and is never imported in client components.

### API, Headers & Commerce Integrity
- **Security Headers (Verified Live on `next start -p 3102`):**
  - `Content-Security-Policy`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(self)`, `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`, `poweredByHeader: false`.
- **Webhooks & Cron:** `/api/payments/razorpay/webhook` verifies `x-razorpay-signature` via `timingSafeEqual` on raw body (512 KB cap) and claims events idempotently via `claim_webhook_event`. `/api/cron/release-reservations` and `/api/internal/reconcile-payments` fail closed if `CRON_SECRET` is unset and compare bearer tokens with `timingSafeEqual`.
- **Commerce Integrity:** Checkout pricing, GST, coupon validation, shipping zones, stock reservations, and order cancellation/refunds are server-authoritative in PostgreSQL RPCs (`_compute_cart_pricing`, `create_order`, `admin_initiate_refund`, `admin_finalize_refund`, `request_order_cancellation`).

### Automated Checks (Executed After Final Edit)
- **ESLint (`npm run lint`):** **PASS** (0 errors)
- **TypeScript (`npm run typecheck`):** **PASS** (0 errors)
- **Vitest (`npm test`):** **PASS** — **17 / 17** test files, **111 / 111** tests passed (includes new `phase-f12-security.test.ts`)
- **Dependency Audit (`npm audit --audit-level=high`):** **PASS** — `0` high/critical vulnerabilities
- **Production Build (`npm run build`):** **PASS** — `56 / 56` routes built cleanly
- **Playwright E2E (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3102 npx playwright test --workers=1`):** **PASS** — **84 passed, 12 skipped, 0 failed**
- **Supabase Security Advisors (`get_advisors`):** **0 errors**; remaining warnings: `auth_leaked_password_protection` (1, manual dashboard), `extension_in_public` (1, `citext`), `anon_security_definer_function_executable` (7, RLS/trigger/Supabase built-in), `authenticated_security_definer_function_executable` (27, RPCs guarded by `is_admin()`/`is_staff()`/`auth.uid()`).
