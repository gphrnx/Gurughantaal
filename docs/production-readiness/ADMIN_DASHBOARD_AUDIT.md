# Phase F9 — Complete Admin Dashboard Audit, Improvements & Verification

**Audit Date:** 2026-12-12  
**Target Environment:** `http://localhost:3001/admin` (Supabase project `wsxlrjqxtbrvhzwothlr`)  
**Phase Status:** **PASS** *(with external credential blockers documented in Section 6)*

---

## 1. Executive Summary

A complete end-to-end audit of the Gurughantaal / Vasudhaiva admin dashboard (`src/app/admin/*` and `src/components/admin/*`) was performed across all 12 admin modules (F9A–F9L). All core modules are database-backed via Supabase with strict `requireStaffClient()` / `requireAdminClient()` server-action guards, middleware (`src/proxy.ts`) route protection, and PostgreSQL RLS/RPC enforcement.

During the audit, several functional, UX, and security gaps were identified and fixed without rebuilding working modules or altering existing development products/shipping zones:
- **F9A (`/admin`)**: Added date-range filter pills (`7d`, `30d`, `90d`, `1y`), rendered Order Fulfilment Breakdown (`fulfilment_counts`) and Payment Status Breakdown (`payment_counts`), added active/total variant counts, added Recent Admin Activity (`audit_logs`), fixed low-stock alert count to use `metrics.low_stock_variants`, and fixed active date-pill text contrast on mobile.
- **F9B (`/admin/products`, `/admin/products/[id]`, `/admin/categories`)**: Added English and Hindi product name editing (`fragrances.english_name`, `fragrances.hindi_name`) on `/admin/products/[id]`, added responsive mobile product cards on `/admin/products`, and added confirmation dialogs for destructive image/category deletions.
- **F9C (`/admin/orders`, `/admin/orders/[orderNumber]`)**: Added responsive mobile order cards on `/admin/orders` and confirmation dialogs on `cancelOrderAction` and `refundOrderAction`.
- **F9D (`/admin/payments`)**: Added KPI summary strip, a dedicated **Refunds** tab (`?tab=refunds`), reconciliation alert banner, and sanitized `returnTo` in `retryNotificationAction` to prevent open-redirect vectors.
- **F9I (`/admin/settings`)**: Added **Seller registered state** (`tax_config.seller_state`) selector, **Integrations & operational readiness** status panel (Supabase, Razorpay Test/Live/Unconfigured, Resend Email, Statutory GST Invoice readiness), and **Legal & policy pages** quick links.
- **F9J (Navigation & Destructive Actions)**: Added a reusable `ConfirmSubmitButton` client component across destructive actions (category delete, product image delete, coupon delete, shipping zone delete, role grant/revoke, order cancel, order refund) and upgraded `AdminNav` with a collapsible mobile menu drawer (`Menu` / `Close`).

---

## 2. Module & Route Audit Matrix

| Phase | Route / Module | Status | Key Features Verified & Improvements Applied |
| :--- | :--- | :--- | :--- |
| **F9A** | `/admin` (Overview) | **PASS** | Live metrics via `admin_dashboard_metrics(p_days)`, date-range filter (`7d`/`30d`/`90d`/`1y`), fulfilment & payment breakdowns, product & variant counts, low-stock & reconciliation banners, recent orders & `audit_logs` activity. |
| **F9B** | `/admin/products`, `/new`, `/[id]`, `/bulk`, `/admin/categories` | **PASS** | Product creation, English & Hindi name editing, descriptions, image upload (MIME + magic-byte sniffing, 5 MB limit) & reordering, categories, featured toggle, variants/SKUs/MRP/selling price/GST, duplicate SKU guard, mobile cards, delete confirmations. |
| **F9C** | `/admin/orders`, `/admin/orders/[orderNumber]` | **PASS** | Server-side search, payment/fulfilment/cancellation/reconciliation filters, pagination, transition guards, shipment & tracking, delivery estimates, inline receipt & PDF download, return inspection & restock, `audit_logs`, mobile cards, cancel/refund confirmations. |
| **F9D** | `/admin/payments` | **PASS** | KPI strip, Payments/Refunds/Webhook Events/Email Logs tabs, search & date/status filters, Razorpay IDs, signature verification status, reconciliation banner, failed email retry with `returnTo` sanitization. |
| **F9E** | `/admin/inventory` | **PASS** | Physical/reserved/available stock, immutable `inventory_movements` ledger, mandatory adjustment reasons, low-stock alerts & thresholds, reservation drift check, reports, cost valuation where `cost_paise` is set. |
| **F9F** | `/admin/shipping` | **PASS** | Shipping zones, allow/block rules, PIN prefixes & exact PINs, state rules, flat & weight-based charges, free-shipping threshold, min order, estimated delivery, activation toggle, delete confirmation. |
| **F9G** | `/admin/coupons` | **PASS** | Create/edit coupons, percentage & fixed discounts, min order, max discount cap, IST start/expiry dates, usage & per-customer limits, product/category scoping, activation toggle, delete confirmation. |
| **F9H** | `/admin/customers` | **PASS** | Customer search, profile & lifetime paid stats, role badges, super-admin role grant/revoke (self-role & last-admin protected), deletion requests, confirmations on role changes. No passwords or tokens exposed. |
| **F9I** | `/admin/settings` | **PASS** | Business details, logo URL validation, GSTIN & **Seller state** (`tax_config.seller_state`), shipping defaults, tax config, social links, **Integrations & operational readiness** panel, legal/policy links. |
| **F9J** | `AdminLayout` & `AdminNav` | **PASS** | Collapsible mobile menu (`Menu`/`Close`), consistent desktop sidebar, zero horizontal overflow across all 12 routes on desktop (`1280×720`) and mobile (`Pixel 7`). |
| **F9K** | Security & Permissions | **PASS** | `src/proxy.ts` redirects unauthenticated `/admin/*` requests to `/login`; `AdminLayout` blocks non-admin/staff users; every mutation enforces `requireStaffClient()`/`requireAdminClient()`; `retryNotificationAction` `returnTo` validated; Supabase security advisors reviewed. |
| **F9L** | Testing & Regression | **PASS** | `lint`, `typecheck`, `vitest` (16/16 files, 107/107 tests), `next build` (55/55 routes), `e2e/phase-f9-admin.spec.ts` (6/6 desktop + mobile), and full sequential Playwright suite (`76 passed, 12 skipped, 0 failed`). |

---

## 3. Defects Discovered & Fixes Implemented

1. **Missing Dashboard Date Filters, Breakdowns & Activity Feed (`src/app/admin/page.tsx`)**
   - *Fix:* Added `?days=7|30|90|365` filter pills wired to `admin_dashboard_metrics`, rendered `fulfilment_counts` and `payment_counts` grids, added active/total variant counts, and added a `Recent activity` feed from `audit_logs`.
2. **Active Date-Range Pill Contrast on Mobile (`src/app/admin/page.tsx`)**
   - *Fix:* Visual screenshot inspection caught dark text on `#0b2038` background for the active `30d` link; wrapped label in `<span className={days === w ? "text-[#f7dfa4]" : ""}>` matching `AdminNav`.
3. **Inability to Edit Product English/Hindi Names (`src/app/admin/products/[id]/page.tsx`, `src/app/admin/actions.ts`)**
   - *Fix:* Added `englishName` and `hindiName` fields to the product edit form and updated `updateProductAction` to persist changes to the linked `fragrances` row.
4. **Open-Redirect Risk in `retryNotificationAction` (`src/app/admin/actions.ts`)**
   - *Fix:* Validated `returnTo` so only internal `/admin...` paths (excluding `//`) are accepted, defaulting to `/admin/payments`.
5. **Missing Refunds Tab & Reconciliation Visibility on `/admin/payments` (`src/app/admin/payments/page.tsx`)**
   - *Fix:* Added KPI summary cards, a `Refunds` tab (`?tab=refunds`), and a reconciliation alert banner linking to `/admin/orders?reconciliation=required`.
6. **Missing Seller State & Integration Status on `/admin/settings` (`src/app/admin/settings/page.tsx`, `src/lib/admin/validation.ts`)**
   - *Fix:* Added `sellerState` (`indianStates`) to `parseTaxConfig` and `/admin/settings`, plus an `Integrations & operational readiness` section (Supabase, Razorpay, Resend, GST invoice readiness) and `Legal & policy pages` links.
7. **Mobile Navigation & Destructive Action Confirmations (`src/components/admin/admin-nav.tsx`, `src/components/admin/confirm-submit-button.tsx`, multiple admin pages)**
   - *Fix:* Made mobile admin nav collapsible, added mobile card views to `/admin/products` and `/admin/orders`, and added `ConfirmSubmitButton` to destructive delete/cancel/refund/role actions.
8. **F5 Registered-Customer Checkout Test URL Wait (`e2e/phase-f5-checkout.spec.ts:172`)**
   - *Root Cause:* `expect(page).toHaveURL(/\/fragrances/)` matched `/login?next=/fragrances` immediately before `signInWithPassword` completed, causing `page.goto("/products/kasturi")` to abort the in-flight auth request and leave the user unauthenticated at `/checkout`.
   - *Fix:* Changed the wait to `page.waitForURL((url) => url.pathname === "/fragrances", { timeout: 15_000 })`, resolving the failure without modifying or weakening any checkout assertions.

---

## 4. Security & Supabase Advisor Findings

- **Route & Action Authorization:** Verified unauthenticated `/admin/*` redirects to `/login?next=...` and authenticated non-staff users see the `Admin access` denied gate.
- **Supabase Security Advisors (`get_advisors`):**
  - `checkout_idempotency` has RLS enabled with no policies (intentional: service-role only).
  - `auth_leaked_password_protection` warning: Enable leaked password protection in Supabase Auth dashboard before production launch.
  - `SECURITY DEFINER` functions in `public` (e.g., `admin_dashboard_metrics`, `admin_adjust_stock`) enforce `public.is_staff()` / `public.is_admin()` internally and set `search_path = 'public'`.

---

## 5. Verification Results (`http://localhost:3001`)

- **`npm run lint`:** PASS (0 errors)
- **`npm run typecheck`:** PASS (0 errors)
- **`npm test -- --run`:** PASS — 16 test files, 107/107 tests passed
- **`npm run build`:** PASS — 55/55 routes compiled
- **`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test e2e/phase-f9-admin.spec.ts`:** PASS — 6/6 passed (Desktop Chromium & Mobile Pixel 7)
- **`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test --workers=1`:** **PASS** — 76 passed, 12 skipped, 0 failed (desktop Chromium & mobile Pixel 7)
- **Screenshots Captured (in conversation scratch directory):**
  - `f9-admin-dashboard-desktop.png`
  - `f9-admin-dashboard-mobile.png`
  - `f9-admin-settings-desktop.png`
  - `f9-admin-settings-mobile.png`

---

## 6. Remaining Blockers & Manual Configuration Requirements

1. **Razorpay Test/Live Credentials (`BLOCKED`):** `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are not set in `.env.local`; live/test payment capture and refunds remain disabled.
2. **Resend Email Credentials (`BLOCKED`):** `RESEND_API_KEY`, `EMAIL_FROM`, and `BUSINESS_NOTIFICATION_EMAIL` are not set; transactional & low-stock emails are logged as skipped/failed in `notification_logs`.
3. **Statutory GST Tax Invoices (`BLOCKED`):** Merchant `GSTIN` and `Seller registered state` must be configured in `/admin/settings` before statutory GST invoices can be issued (order receipts remain available).
4. **Supabase Auth Leaked Password Protection (`PENDING MANUAL SECURITY TASK`):** Verified via `supabase_mcp` `get_advisors` (`auth_leaked_password_protection`) that HaveIBeenPwned leaked password protection is still disabled in Supabase Auth. Enable it in the Supabase Auth dashboard (*Authentication → Sign In / Providers → Password Settings*) before production launch.
