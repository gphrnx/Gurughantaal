# Phase F13B — Owner Configuration & Supabase Production Readiness Audit

**Project:** Gurughantaal (`/Users/priyanshusrivastava/Google/Gurughantaal`)  
**Supabase Project:** `Gurughantaal` (`wsxlrjqxtbrvhzwothlr`, region `ap-south-1`, Postgres `17.12.0.002`, status `ACTIVE_HEALTHY`)  
**Audit Date:** 2026-12-12  
**Overall Phase F13B Status:** **PENDING OWNER INPUT & MANUAL DASHBOARD ACTIONS**  
**Safe to Begin F14 (Razorpay)?** **YES — for Razorpay Test Mode (`rzp_test_...`)** once `.env.local`/staging test keys are supplied. **NO — for Razorpay Live Mode (`rzp_live_...`) or Production Launch** until all `PENDING OWNER INPUT` and `PENDING MANUAL ACTION` items below are resolved.

---

## Status Legend

- **PASS** — Verified and configured.
- **PENDING OWNER INPUT** — Information required from the business owner.
- **PENDING MANUAL ACTION** — Dashboard, hosting, or external action required.
- **BLOCKED** — Cannot proceed safely until prerequisites are met.
- **NOT APPLICABLE** — Not required for the current scope.

---

## 1. Business Information Status

Audited `store_settings` (Supabase `wsxlrjqxtbrvhzwothlr`), `src/lib/env.ts`, `.env.local`, `/admin/settings`, and `src/lib/policies.ts`.

| Field | Current Value / Source | Status | Notes |
| --- | --- | --- | --- |
| Brand / Store Name | `Gurughantaal` (and `Vasudhaiva` in `store_settings.business_name` & `src/lib/env.ts`) | **PASS / VERIFY** | Storefront & PDF receipts use `GURUGHANTAAL`; `store_settings.business_name` is `"Vasudhaiva"`. Confirm whether legal/display name should be `"Gurughantaal"` or `"Vasudhaiva"`. |
| Legal Business / Entity Name | Not configured (`store_settings.business_name` = `"Vasudhaiva"`, `src/lib/env.ts` `legalName` = `"Vasudhaiva"`) | **PENDING OWNER INPUT** | Must be exact registered legal entity name (Proprietorship / LLP / Pvt Ltd). |
| Registered Business Address | `null` in `store_settings.business_address` & `EMPTY` in `NEXT_PUBLIC_BUSINESS_ADDRESS` | **PENDING OWNER INPUT** | Required for statutory invoices, footer/contact page, and Razorpay KYC. |
| Business State & GST State Code | `tax_config.seller_state` unset (`{}` in `store_settings`) | **PENDING OWNER INPUT** | Required for CGST+SGST (intra-state) vs IGST (inter-state) invoicing. |
| GSTIN | `null` in `store_settings.gstin` | **PENDING OWNER INPUT** | Optional if exempt under threshold; mandatory for statutory GST tax invoices. |
| Business Contact Phone | `null` in `store_settings.contact_phone` & `EMPTY` in `NEXT_PUBLIC_CONTACT_PHONE` | **PENDING OWNER INPUT** | Required for customer support & Razorpay merchant verification. |
| Customer Support Email | `null` in `store_settings.contact_email` & `EMPTY` in `NEXT_PUBLIC_CONTACT_EMAIL` | **PENDING OWNER INPUT** | Also needed for `EMAIL_FROM` / `EMAIL_REPLY_TO` / `BUSINESS_NOTIFICATION_EMAIL`. |
| Bulk-Order Email | `null` in `store_settings.bulk_email` & `EMPTY` in `NEXT_PUBLIC_BULK_EMAIL` | **PENDING OWNER INPUT** | Used on `/bulk-orders` and `/contact`. |
| Business Operating Hours | `null` in `store_settings.business_hours` & `EMPTY` in `NEXT_PUBLIC_BUSINESS_HOURS` | **PENDING OWNER INPUT** | Displayed on `/contact` when configured. |
| Grievance Officer Name & Contact | Not present in `store_settings` or `src/lib/policies.ts` | **PENDING OWNER INPUT** | Required under Consumer Protection (E-Commerce) Rules, 2020 (India) before public launch. |
| Return / Replacement Window | `48 hours` transit-damage reporting in `src/lib/policies.ts`, with `[Owner confirmation pending: final return window and return-pickup/shipping terms.]` | **PENDING OWNER INPUT** | Owner must confirm final return/replacement window and return-pickup/shipping cost terms. |
| Cancellation Cutoff | Pre-dispatch cancellation request implemented; `src/lib/policies.ts` has `[Owner confirmation pending: cut-off hours and any exceptions for bulk or custom orders.]` | **PENDING OWNER INPUT** | Owner must confirm cut-off hours and bulk/custom order exceptions. |
| Refund Policy Details | Razorpay original-payment-method refund flow implemented; settlement timing depends on bank/provider | **PENDING OWNER INPUT** | Owner must confirm any non-refundable items or restocking/shipping deductions. |

---

## 2. Supabase Auth Security Status

Inspected `auth.users` (14 rows), `profiles`, `user_roles`, and Supabase `get_advisors` (`type: "security"`) on `wsxlrjqxtbrvhzwothlr`.

| Check | Status | Details & Required Action |
| --- | --- | --- |
| Existing Admin Account (`phrnxs@gmail.com`) | **PASS** | Confirmed in `auth.users` (`confirmed_at: 2026-12-10`, roles `customer` + `admin` in `user_roles`). Untouched; not locked out. |
| Leaked Password Protection (`auth_leaked_password_protection`) | **PENDING MANUAL ACTION** | `get_advisors` reports `WARN`: `Leaked password protection is currently disabled` (HaveIBeenPwned check). Cannot be toggled via SQL/MCP. **Dashboard Path:** Supabase Dashboard → Project `Gurughantaal` (`wsxlrjqxtbrvhzwothlr`) → **Authentication** → **Sign In / Providers (Email)** → Enable **Prevent use of leaked passwords** → Save. Re-run `get_advisors` afterward to verify `0` auth warnings. |
| Email Auth & Password Recovery | **PASS (Dev) / PENDING MANUAL ACTION (Prod)** | Email provider is active (`providers: ["email"]`). `/forgot-password`, `/reset-password`, `/auth/callback`, and `/auth/confirm` are implemented. |
| Site URL & Redirect URLs | **PENDING MANUAL ACTION** | Local `.env.local` uses `http://localhost:3001`. Before production launch, set **Authentication → URL Configuration → Site URL** to `https://<production-domain>` and **Redirect URLs** to `https://<production-domain>/auth/callback` and `https://<production-domain>/auth/confirm` (remove `localhost` URLs from production project). |
| Postgres Security Advisors | **PASS (with 1 accepted INFO, 1 extension WARN, RPC DEFINER WARNs)** | `0` `ERROR` findings; `0` `function_search_path_mutable` warnings. `checkout_idempotency` has RLS enabled with no policies (`INFO`, intentional — service-role only). `citext` in `public` (`WARN`) and `SECURITY DEFINER` RPCs executable by `authenticated`/`anon` (`WARN`, gated internally via `auth.uid()`/`is_admin()`/`is_staff()`) are existing Phase F12 baselines. |

---

## 3. Backup & Point-in-Time Recovery (PITR) Status

| Check | Status | Details & Required Action |
| --- | --- | --- |
| Automated Daily Backups | **PENDING MANUAL ACTION** | Cannot be verified via SQL or `supabase_mcp` (`get_project` does not expose billing plan or backup snapshots). **Dashboard Path:** Supabase Dashboard → Project `Gurughantaal` → **Database** → **Backups**. Verify the project plan (Free tier does **not** include daily backups or PITR; **Pro plan** or higher is required for automated daily backups). |
| Point-in-Time Recovery (PITR) | **PENDING MANUAL ACTION** | Requires Supabase **Pro plan + PITR add-on** (recommended for live e-commerce). Verify status and retention period in **Database → Backups → Point in Time**. |
| Recent Backup Verification | **PENDING MANUAL ACTION** | Confirm at least one recent completed backup snapshot exists in **Database → Backups** before any production data cleanup or live launch. |
| Restoration Procedure | **PASS (Documented)** | Documented in [BACKUP_AND_RECOVERY.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/BACKUP_AND_RECOVERY.md): (1) Restore PITR/snapshot to pre-incident timestamp; (2) Verify `supabase/migrations/` state; (3) Redeploy compatible app version; (4) Run `POST /api/internal/reconcile-payments` until `paymentsChecked === 0` and `refundsChecked === 0`; (5) Run `POST /api/cron/release-reservations` and verify `stock_reserved` against `stock_reservations`. |

---

## 4. Production Environment Readiness

Audited `.env.example`, `.env.local` (values NOT printed), `src/lib/env.ts`, and deployment docs.

| Variable | Local `.env.local` Status | Production Status | Notes |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | `http://localhost:3001` | **PENDING OWNER INPUT** | Set to confirmed `https://<production-domain>` (never `localhost`). |
| `NEXT_PUBLIC_SUPABASE_URL` | Set (`wsxlrjqxtbrvhzwothlr`) | **PENDING OWNER INPUT** | Confirm whether production uses a dedicated Supabase project or `wsxlrjqxtbrvhzwothlr` after cleanup. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Configured (len 46) | **PENDING MANUAL ACTION** | Set from production Supabase project **Settings → API**. |
| `SUPABASE_SERVICE_ROLE_KEY` | Configured (len 219) | **PENDING MANUAL ACTION** | Server-only. Never prefix with `NEXT_PUBLIC_` or copy dev keys blindly. |
| `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET` | `product-images` | **PASS** | Ensure `product-images` bucket exists in production Supabase Storage. |
| `CRON_SECRET` | Configured (len 64) | **PENDING MANUAL ACTION** | Generate fresh high-entropy secret (`openssl rand -hex 32`) for production. |
| `CONTACT_RATE_LIMIT_SECRET` | Configured (len 64) | **PENDING MANUAL ACTION** | Generate fresh high-entropy secret (`openssl rand -hex 32`) for production. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **EMPTY** | **BLOCKED / F14** | Test keys (`rzp_test_...`) in F14; live keys (`rzp_live_...`) only after staging acceptance. |
| `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `BUSINESS_NOTIFICATION_EMAIL` | **EMPTY** | **PENDING OWNER INPUT** | Requires Resend account, verified sending domain, and owner support/notification emails. |
| `NEXT_PUBLIC_CONTACT_PHONE`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_BULK_EMAIL`, `NEXT_PUBLIC_BUSINESS_ADDRESS`, `NEXT_PUBLIC_BUSINESS_HOURS` | **EMPTY** | **PENDING OWNER INPUT** | Fallback/public env vars; keep blank until owner confirms. |

---

## 5. Cron & Background Job Readiness

Audited [release-reservations/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/cron/release-reservations/route.ts) and [reconcile-payments/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/internal/reconcile-payments/route.ts).

| Job / Endpoint | Auth & Method | Idempotency, Retries & Logging | Status |
| --- | --- | --- | --- |
| `/api/cron/release-reservations` (Expired reservations + pending low-stock alert dispatch) | `GET` / `POST`, `Authorization: Bearer <CRON_SECRET>` via `safeEqualStrings` | Calls idempotent `release_expired_reservations` RPC; catches & logs `processPendingLowStockAlerts()` errors without failing reservation release. | **PASS (Code) / PENDING MANUAL ACTION (Scheduler)** |
| `/api/internal/reconcile-payments` (Stale payment & refund reconciliation) | `POST` only (`GET` returns `405`), `Authorization: Bearer <CRON_SECRET>` via `timingSafeEqual` | Claims stale rows (`staleSeconds: 120`, `limit: 20`) idempotently; logs errors and returns `500` on failure. | **PASS (Code) / PENDING MANUAL ACTION (Scheduler)** |
| Hosting Cron Configuration | No `vercel.json` or external scheduler in repo; `pg_cron` extension not enabled | **Recommended schedule:** `/api/cron/release-reservations` every `5` minutes (`*/5 * * * *`); `/api/internal/reconcile-payments` (`POST`) every `10` minutes (`*/10 * * * *`) with `Authorization: Bearer $CRON_SECRET`. | **PENDING MANUAL ACTION** |

---

## 6. Development Data Isolation & Cleanup Plan

Audited live database records in `wsxlrjqxtbrvhzwothlr`:

- **Products & Variants:** **13** `published` products (`agarbatti-sample`, `dhupbatti-sample`) and **16** variants — **all 16 SKUs are dev samples** (`DEV-*`, `Sample 50g Pack` / `Sample 100g Pack`).
- **Reservation Drift Detected:** `product_variants.stock_reserved` sums to **23** across 6 `DEV-*` variants, whereas `stock_reservations` has only **1** active row (`quantity: 1` for test order `VQ-20261212-001043`).
- **Shipping Zones:** All **4** `shipping_zones` are explicitly named `(Sample Dev)` (`Restricted Test PINs (Sample Dev)`, `Delhi NCR (Sample Dev - Flat)`, `Maharashtra & Gujarat (Sample Dev - Weight)`, `Pan-India Metro & Major States (Sample Dev)`).
- **Orders & Logs:** **1** test order (`VQ-20261212-001043`, `rohan.admintest@example.com`, `22800` paise, `pending`), **8** `notification_logs`, **48** `audit_logs`, **63** `inventory_movements`.
- **Users:** **14** `auth.users` / `profiles` — **1** real admin (`phrnxs@gmail.com`) and **13** Playwright test users (`f6-admin-*@example.com`, `f9-admin-*@example.com`, `f9-cust-*@example.com`).
- **Environment Isolation:** Currently `wsxlrjqxtbrvhzwothlr` serves as the shared dev/staging Supabase project. **Recommendation:** Create a dedicated production Supabase project (or take a verified backup + execute the cleanup plan below before launch).

### Proposed Cleanup Plan (DO NOT RUN WITHOUT OWNER APPROVAL + VERIFIED BACKUP)
1. **Verify Backup:** Confirm a fresh Supabase backup/snapshot exists.
2. **Preserve:** Keep `phrnxs@gmail.com` (`admin` + `customer` roles in `user_roles` and `profiles`) and `store_settings` singleton row (`id = true`).
3. **Remove Test Users:** Delete the 13 `*@example.com` test users via Supabase Auth Admin API (cascading `profiles` / `user_roles`).
4. **Remove Test Orders & Logs:** Delete test order `VQ-20261212-001043` (`stock_reservations`, `order_items`, `order_addresses`, `order_status_history`, `orders`), plus dev `notification_logs`, `inventory_movements`, and test `audit_logs`.
5. **Replace Sample Catalogue & Shipping Zones:** Deactivate/remove the 13 `DEV-*` sample products/16 variants and 4 `(Sample Dev)` shipping zones once real production catalogue SKUs, pricing, HSN/GST rates, and shipping zones are loaded.

**Status:** **PENDING OWNER INPUT** (decision on separate prod Supabase project vs. cleaning `wsxlrjqxtbrvhzwothlr`).

---

## 7. GST & Legal Configuration

- **GSTIN Format & State Alignment (Implemented in F13B):** Added `INDIAN_STATE_GST_CODES` in [indian-states.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/indian-states.ts) and `parseOptionalGstin()` + `gstinMatchesSellerState()` in [validation.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/admin/validation.ts). `updateSettingsAction` now rejects malformed 15-character GSTINs (`error=invalid_gstin`) and rejects GSTINs whose 2-digit prefix does not match `sellerState` (`error=gstin_state_mismatch`).
- **GST Calculation Behavior:** `_compute_cart_pricing()` uses tax-inclusive Indian MRP pricing: `round(taxable_gross * tax_rate_bps / (10000 + tax_rate_bps))` per line item. Variant-level `tax_rate_bps` (currently `1200` = 12% on dev variants) overrides `store_settings.tax_config.default_tax_rate_bps`.
- **Statutory Invoice Status:** [invoices.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/invoices.ts) currently issues an **"ORDER SUMMARY & PAYMENT RECEIPT"** with an explicit note that statutory GSTIN / HSN tax invoice details are pending merchant tax registration configuration. Full CGST+SGST vs IGST split, HSN codes, and seller GSTIN/address rendering remain **BLOCKED** until owner supplies GSTIN, registered state/address, and CA-confirmed HSN/GST rates.

---

## 8. Admin Settings Verification (`/admin/settings`)

- **Authorization:** `requireAdminClient()` enforces `isSuperAdmin` (`admin` role); staff-only accounts see read-only inputs.
- **Validation:** Email (`parseOptionalEmail`), logo URL (`isSafeLocalAssetPath` or Supabase Storage public URL), shipping/min-order bounds (`parseShippingPaise`), tax config (`parseTaxConfig`), social URLs (`parseSocialLinks`), and now **GSTIN format + seller-state code alignment** (`parseOptionalGstin`, `gstinMatchesSellerState`).
- **Persistence & Audit Logs:** Persists to `store_settings` (`id = true`), logs `settings.updated` in `audit_logs`, and revalidates `/admin/settings`, `/admin/shipping`, `/cart`, `/checkout`, and `/`.
- **Mobile Usability & Policy Links:** Verified on Desktop Chrome (`1280×720`) and Mobile Pixel 7 (`412×915`) with zero horizontal overflow; all 5 policy routes + `/contact` are linked.

---

## 9. Verification Results (Post-Edit)

| Check | Result | Details |
| --- | --- | --- |
| `npm run lint` | **PASS** | 0 errors |
| `npm run typecheck` | **PASS** | 0 errors |
| `npm test -- --run` | **PASS** | 17 test files, **112/112** tests passed (including new GSTIN & state-code validation tests in `admin-validation.test.ts`) |
| `npm run build` | **PASS** | Compiled cleanly; **56/56** routes generated |
| Playwright `e2e/phase-f9-admin.spec.ts` | **PASS** | **6/6** passed (`chromium` desktop + `mobile` Pixel 7 against `next start -p 3104`) |
| Supabase `get_advisors` (`security`) | **PASS (1 Auth WARN)** | `0` errors; `auth_leaked_password_protection` remains `WARN` pending manual dashboard toggle |

---

## 10. Exact Remaining Owner Actions & F14 Readiness

1. **Supply Missing Business & Legal Details** (see Section 1): Legal entity name, registered address, state, GSTIN (if applicable), support phone/email, bulk email, hours, Grievance Officer name & contact, and final return/cancellation policy terms.
2. **Supabase Dashboard (Manual Actions):**
   - Enable **Leaked Password Protection** under **Authentication → Sign In / Providers (Email)**.
   - Confirm **Pro Plan + Daily Backups / PITR** under **Database → Backups** and verify a recent snapshot.
   - Configure production **Site URL** and **Redirect URLs** (`/auth/callback`, `/auth/confirm`) once the production domain is finalized.
3. **Production Environment & Cron:** Confirm production domain, decide on separate production Supabase project vs. cleaning `wsxlrjqxtbrvhzwothlr`, supply Resend domain/keys, and configure hosting cron jobs for `/api/cron/release-reservations` and `/api/internal/reconcile-payments`.
4. **F14 (Razorpay Test Mode) Readiness:** **Safe to begin F14** in Test Mode (`rzp_test_...`) while the above production/legal items are gathered in parallel. Do **not** enable `rzp_live_...` until all `PENDING OWNER INPUT` and `PENDING MANUAL ACTION` items are `PASS`.
