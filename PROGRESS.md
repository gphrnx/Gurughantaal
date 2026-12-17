# Vasudhaiva / Gurughantaal — Audit & Implementation Progress

**Target Environment:** `http://localhost:3001` (Supabase project `wsxlrjqxtbrvhzwothlr`)  
**Last Updated:** 2026-12-12

---

## Completed Phases

### Phase F1–F3 — Catalogue, Pricing, GST & Coupons
- **Status:** **PASS**
- **Summary:** Storefront catalogue, variant selection, cart sync, server-authoritative pricing (`_compute_cart_pricing`), inclusive GST calculation, and coupon validation/redemption.

### Phase F4 — Shipping & Delivery Audit & Fix
- **Status:** **PASS**
- **Report:** [SHIPPING_DELIVERY_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/SHIPPING_DELIVERY_AUDIT.md)
- **Summary:** Dynamic `shipping_zones` (4 active sample rules), PIN-code serviceability, minimum-order enforcement, and admin shipping CRUD.

### Phase F5 — Complete Checkout Audit & Fix
- **Status:** **PASS**
- **Report:** [CHECKOUT_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/CHECKOUT_AUDIT.md)
- **Summary:** Guest & registered checkout, saved address selection, separate billing address snapshot (`orders.billing_address`), order summary thumbnails/MRP, and safe `503` payment initiation failure when Razorpay is unconfigured.

### Phase F6 — Order Management, Tracking and Invoice Audit & Fix
- **Status:** **PASS** (Statutory GST tax invoice remains **BLOCKED** pending merchant GSTIN)
- **Report:** [ORDER_INVOICE_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/ORDER_INVOICE_AUDIT.md)
- **Summary:**
  - Fixed `create_order()` idempotency column alignment (`actor_type`, `request_fingerprint`) while keeping `p_billing_address`.
  - Added customer cancellation / cancellation request flow (`POST /api/orders/[orderNumber]/cancel`, `request_order_cancellation()`, `admin_resolve_cancellation_request()`).
  - Added billing address display, chronological timeline, shipment delivery windows, inline receipt viewing (`?inline=1`), and PDF download on customer and admin order views.
  - Added server-side search, fulfilment & cancellation filters, pagination, valid transition guards, and `audit_logs` activity history in `/admin/orders` and `/admin/orders/[orderNumber]`.
  - Verified with `lint`, `typecheck`, `vitest` (14 files, 96/96 passed), `next build` (54/54 routes), rolled-back SQL regression, and Playwright desktop/mobile suite (61 passed, 11 skipped).

### Phase F7 — Payments & Notifications: Complete Audit, Implementation & Verification
- **Status:** **PASS** (Live Razorpay Test Mode capture/refunds and live Resend delivery remain **BLOCKED** pending `.env.local` credentials; statutory GST tax invoice remains **BLOCKED** pending merchant GSTIN)
- **Report:** [PAYMENTS_NOTIFICATIONS_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/PAYMENTS_NOTIFICATIONS_AUDIT.md)
- **Summary:**
  - Applied migration `phase_f7_payments_notifications` (`payments.signature_verified`, `payments.signature_verified_at`, `record_payment_signature_verified()`, `notification_logs.metadata`/`updated_at`, and admin query indexes).
  - Hardened Razorpay verification, webhook extraction (`refund.entity.payment_id`), reconciliation, and Test Mode detection.
  - Implemented 9 responsive Gurughantaal/Vasudhaiva transactional email templates with `notification_logs` idempotency, retry backoff, and failure logging across verification, webhooks, reconciliation, and admin actions.
  - Added customer refund status visibility and expired-window messaging in `OrderView`, plus `/admin/payments` (search, status/date filters, webhook events, email logs, and retry) and order-level webhook/email logs in `/admin/orders/[orderNumber]`.
  - Verified with `lint`, `typecheck`, `vitest` (15 files, 105/105 passed), `next build` (55/55 routes), rolled-back SQL regression, and Playwright desktop/mobile suite (64 passed, 12 skipped).


### Phase F8 — Inventory Management: Complete Audit, Implementation & Verification
- **Status:** **PASS** (Live Resend low-stock alert emails remain **BLOCKED** pending `RESEND_API_KEY`, `EMAIL_FROM`, and `BUSINESS_NOTIFICATION_EMAIL`; cost-based valuation awaits per-variant purchase cost entry)
- **Report:** [INVENTORY_MANAGEMENT_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/INVENTORY_MANAGEMENT_AUDIT.md)
- **Summary:**
  - Applied Phase F8 database hardening (`product_variants.cost_paise`, `inventory_movements.stock_reserved_before/after`, `inventory_movements_immutable_trg` + `FOR SELECT`-only RLS, `low_stock_alerts` with partial unique index, `admin_set_stock_level`, `admin_update_variant_inventory_settings`, `admin_restock_returned_item`, `admin_acknowledge_low_stock_alert`, and movement logging across `create_order`, `release_expired_reservations`, `mark_payment_failed`, `cancel_unpaid_order`, and `admin_cancel_order`).
  - Upgraded `/admin/inventory` with 6 KPI cards, reservation drift detection, deduplicated low-stock/out-of-stock alerts, search/category/status filters, pagination, desktop & mobile adjustment forms with mandatory reasons, immutable movement history with actor/date filters, and inventory reports.
  - Added Return Inspection & Restock UI to `/admin/orders/[orderNumber]` and hardened `useCartStore.addItem()` stock clamping.
  - Verified with `lint`, `typecheck`, `vitest` (16 files, 107/107 passed), `next build` (55/55 routes), rolled-back SQL regression, and Playwright desktop/mobile (`e2e/phase-f8-inventory.spec.ts`: 6/6 passed).

### Phase F9 — Complete Admin Dashboard Audit, Improvements & Verification
- **Status:** **PASS** (Live Razorpay, live Resend emails, and statutory GST invoices remain **BLOCKED** pending `.env.local` credentials and merchant GSTIN/seller state)
- **Report:** [ADMIN_DASHBOARD_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/ADMIN_DASHBOARD_AUDIT.md)
- **Summary:**
  - Audited all 12 admin routes (`/admin`, `/products`, `/categories`, `/orders`, `/payments`, `/inventory`, `/customers`, `/coupons`, `/shipping`, `/enquiries`, `/content`, `/settings`) on desktop and mobile.
  - Upgraded `/admin` with date-range filters (`7d`/`30d`/`90d`/`1y`), fulfilment & payment status breakdowns, variant counts, and `audit_logs` recent activity.
  - Added English & Hindi product name editing on `/admin/products/[id]`, mobile card views on `/admin/products` and `/admin/orders`, a `Refunds` tab & reconciliation banner on `/admin/payments`, `Seller state` + `Integrations & operational readiness` + policy links on `/admin/settings`, collapsible mobile admin navigation, and `ConfirmSubmitButton` confirmations for destructive actions.
  - Fixed `retryNotificationAction` `returnTo` open-redirect validation and active date-pill contrast on mobile.
  - Verified with `lint`, `typecheck`, `vitest` (16 files, 107/107 passed), `next build` (55/55 routes), and Playwright (`e2e/phase-f9-admin.spec.ts`: 6/6 passed; full sequential suite: 76 passed, 12 skipped, 0 failed after fixing the `/login?next=/fragrances` URL wait race in `e2e/phase-f5-checkout.spec.ts`).
  - Verified via Supabase security advisors (`get_advisors`) that `auth_leaked_password_protection` remains disabled in Supabase Auth (pending manual dashboard toggle).

### Phase F10 — Storefront Content, SEO & Policies
- **Status:** **PASS** *(owner-supplied legal/contact details documented)*
- **Report:** [STOREFRONT_CONTENT_SEO_POLICIES_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/STOREFRONT_CONTENT_SEO_POLICIES_AUDIT.md)
- **Summary:**
  - Added dedicated `/policies/cancellation` (`Cancellation Policy`) alongside `/policies/shipping`, `/policies/returns`, `/policies/privacy`, and `/policies/terms`, aligned with implemented unpaid-order expiry, pre-dispatch cancellation requests, and Razorpay refund flows.
  - Linked all 5 policies in the footer (`supportLinks`), checkout consent, sitemap, and `/admin/settings` (fixing broken `/admin/settings` policy links).
  - Added `Organization` JSON-LD on `/` using verified business fields only, disallowed `/wishlist` in `robots.ts`, and filtered `sitemap.ts` to active, priced, non-preview products.
  - Verified with `lint`, `typecheck`, `vitest` (16 files, 107/107 passed), `next build` (56/56 routes), and Playwright (`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test --workers=1`: **84 passed, 12 skipped, 0 failed**).

### Phase F11 — Complete UI/UX, Mobile Responsiveness & Performance Audit
- **Status:** **PASS**
- **Report:** [UI_UX_RESPONSIVENESS_PERFORMANCE_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/UI_UX_RESPONSIVENESS_PERFORMANCE_AUDIT.md)
- **Summary:**
  - Audited storefront, product, fragrance, cart, checkout, account, order tracking, and admin screens on Desktop Chromium (`1280×720`) and Mobile Pixel 7 (`412×915`), plus `360px`–`1440px` viewports.
  - **Performance:** Replaced `motion/react` in `Reveal` with `IntersectionObserver` + CSS transitions; switched LCP images to Next.js 16 `preload` + `fetchPriority="high"` while removing `priority` contention from below-the-fold cards; trimmed secondary Devanagari font weights and disabled preload; added anonymous public-route fast-path in `src/proxy.ts`; modernized `[...arr].sort()` to `.toSorted()` and `tsconfig.json` target to `ES2023`.
  - **Accessibility & Modern Web Standards:** Migrated `OverlayPanel` to native `<dialog>` (`showModal()`) with CSS `overscroll-behavior: contain` (eliminating body-scroll-lock CLS); added IME composition safety (`isComposing` / `keyCode === 229`) to `CouponPanel`; improved WCAG AA contrast in `Footer`, `FragranceCard`, `ProductCard`, and `CartView`; updated `/api/health` to verify live Supabase connectivity (`503` on failure).
  - **Visual & Mobile Polish:** Tightened `ProductGallery` aspect ratio (`aspect-[16/10]`) and removed double padding; added pill backdrop to hero artwork caption; expanded `CartView` touch targets (`h-9 w-9` + `after:-inset-1`) and `FooterLink` tap height (`min-h-[32px]`).
  - **Verification:** `lint` (0 errors), `typecheck` (0 errors), `vitest` (16 files, **107/107 passed**), `next build` (**56/56 routes**), and Playwright (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3002 npx playwright test --workers=1`: **84 passed, 12 skipped, 0 failed**).
  - **Remaining Recommendations:** Move CSP `script-src` from `'unsafe-inline'` to per-request nonces, deduplicate `hero-sage-earth@2x.webp`, and migrate `ProductGallery` zoom lightbox to `<dialog>`.

### Phase F12 — Complete Security & Production-Readiness Audit
- **Status:** **PARTIAL / PRE-LAUNCH READY** *(Zero CRITICAL or HIGH code/database issues remain; `auth_leaked_password_protection` dashboard toggle, live Razorpay/Resend credentials, production URL, PITR backups, and test-data cleanup remain **BLOCKED** pending owner activation in F13+)*
- **Report:** [SECURITY_PRODUCTION_READINESS_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/SECURITY_PRODUCTION_READINESS_AUDIT.md)
- **Summary:**
  - Audited auth & RBAC, 35-table RLS & grants, storage bucket policies, `SECURITY DEFINER` functions, API routes, webhooks, CSP/security headers, commerce integrity, and production configuration.
  - Applied migration [202612120003_phase_f12_security_hardening.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612120003_phase_f12_security_hardening.sql) (`phase_f12_security_hardening` on hosted Supabase) pinning `search_path = public` on `set_updated_at`, `next_order_number`, and `_infer_indian_state_from_pin`, and revoking `PUBLIC`/`anon`/`authenticated` `EXECUTE` on `_resolve_shipping_rule` and `trg_sync_low_stock_on_movement`.
  - Added `safeJsonLd()` (`<` escaping) for JSON-LD `<script>` tags on `/` and `/products/[slug]`, normalized `orderNumber` in `GET /api/orders/[orderNumber]`, and added [phase-f12-security.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f12-security.test.ts).
  - **Verification:** `lint` (0 errors), `typecheck` (0 errors), `vitest` (17 files, **111/111 passed**), `npm audit --audit-level=high` (0 vulnerabilities), `next build` (**56/56 routes**), live HTTP security header check, Supabase `get_advisors` (`0` errors, `0` `function_search_path_mutable`), and Playwright (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3102 npx playwright test --workers=1`: **84 passed, 12 skipped, 0 failed**).

### Phase F13 — GitHub Synchronization & Release Preparation
- **Status:** **PARTIAL / READY FOR CONTROLLED RELEASE** *(Code, migrations, CI, build, and full regression pass; push/tag/deploy and live payment/email/statutory owner setup remain gated)*
- **Report:** [RELEASE_PREPARATION_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/RELEASE_PREPARATION_AUDIT.md)
- **Summary:**
  - Audited git status, remotes (`origin` at `0fe4059`), `.gitignore` (added `!.env.example` so the secret-free template is tracked while `.env.local` remains ignored), secret hygiene, dependencies (`0` high/critical vulnerabilities), CI (`.github/workflows/ci.yml`), and all 25 Supabase migrations against hosted project `wsxlrjqxtbrvhzwothlr`.
  - Executed full final regression: `lint` (0 errors), `typecheck` (0 errors), `vitest` (17 files, **111/111 passed**), `npm audit --audit-level=high` (0 vulnerabilities), `next build` (**56/56 routes**), and Playwright (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3103 npx playwright test --workers=1`: **84 passed, 12 skipped, 0 failed**).
  - Consolidated F11–F13 changes into a clean local release commit on `main` (not pushed, merged, tagged, or deployed).

### Phase F13B — Owner Configuration & Supabase Production Readiness
- **Status:** **PENDING OWNER INPUT & MANUAL DASHBOARD ACTIONS** *(Safe to begin F14 in Razorpay Test Mode; production launch & Razorpay Live Mode remain gated)*
- **Report:** [OWNER_CONFIGURATION_SUPABASE_READINESS_AUDIT.md](file:///Users/priyanshusrivastava/Google/Gurughantaal/docs/production-readiness/OWNER_CONFIGURATION_SUPABASE_READINESS_AUDIT.md)
- **Summary:**
  - Audited `store_settings`, `src/lib/env.ts`, `.env.local` (status-only, no secrets exposed), policy pages, cron endpoints (`/api/cron/release-reservations`, `/api/internal/reconcile-payments`), and hosted Supabase project `wsxlrjqxtbrvhzwothlr` (Auth, advisors, and dev-data isolation: 13 `DEV-*` products/16 variants, 4 `(Sample Dev)` shipping zones, 1 test order, 13 `@example.com` test users).
  - Added Indian 15-character GSTIN format validation (`parseOptionalGstin`) and GSTIN-to-seller-state code verification (`INDIAN_STATE_GST_CODES`, `gstinMatchesSellerState`) to `/admin/settings` and `updateSettingsAction`.
  - Verified with `lint` (0 errors), `typecheck` (0 errors), `vitest` (17 files, **112/112 passed**), `next build` (**56/56 routes**), and Playwright (`e2e/phase-f9-admin.spec.ts`: **6/6 passed** on desktop & mobile).
