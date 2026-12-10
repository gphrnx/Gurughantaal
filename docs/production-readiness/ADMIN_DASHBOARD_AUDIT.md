# Gurughantaal / Vasudhaiva — Administrative Dashboard Audit

**Audit Date:** 2026-12-10  
**Target Environment:** `http://localhost:3001/admin`  
**Final Verdict:** **ADMIN DASHBOARD IMPLEMENTED — CONFIGURATION MISSING** *(with minor documented gaps: no `/admin/fragrances` CRUD page, no `/admin/audit-logs` viewer, and `store_settings` contact fields are not yet wired into `/contact` or the footer)*

---

## 1. Executive Answers (1–18)

1. **Does the admin dashboard actually exist?**  
   **Yes.** `src/app/admin/` contains 14 route/layout/action files (~4,900 lines of TypeScript/TSX) implementing a complete operations console.
2. **Is it fully implemented or partially implemented?**  
   **Substantially implemented** for core e-commerce operations (dashboard metrics, products, variants, images, categories, inventory, orders, shipments, refunds, reconciliation, customers, role management, account deletion requests, coupons, enquiries, editorial content, and store settings). Two secondary modules are absent: a dedicated `/admin/fragrances` manager and an `/admin/audit-logs` viewer (though `audit_logs` is written by `log_admin_action`).
3. **Why is the current admin access screen displayed?**  
   `src/app/admin/layout.tsx` (lines 18–25) checks `if (!supabaseConfigured || !context)` and renders `AdminGate` (lines 80–121). Because `supabaseConfigured` is `false`, `AdminGate` renders `"Admin access"` and `"The store database is not configured in this environment. Admin tools require Supabase credentials and an assigned admin role."` with `"Return to store"`.
4. **Which specific configuration variables are missing or invalid?**  
   `.env.local` and `.env` are absent. In `src/lib/env.ts` (lines 69–73), `supabaseConfigured` requires:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`  
   *(Note: Razorpay variables are **not** required for admin access, though `refundOrderAction` checks `razorpayConfigured` before calling Razorpay.)*
5. **Is Supabase connected?**  
   **No.** `GET http://localhost:3001/api/health` returns `{"app":"ok","database":"not_configured","payments":"not_configured","email":"not_configured"}`.
6. **Are the required database migrations available?**  
   **Yes.** All 17 SQL migrations exist in `supabase/migrations/` (from `202612040001_initial_schema.sql` through `202612090002_phase6_security_rls_hardening.sql`), plus `supabase/seed/seed.sql`.
7. **How is the first administrator created securely?**  
   Users cannot self-assign `admin` (`handle_new_user()` trigger always assigns `'customer'`, and `user_roles` RLS `roles_admin_all` requires `public.is_admin()`). The first admin must be bootstrapped out-of-band via SQL / service-role after signing up (see `ADMIN_BOOTSTRAP_GUIDE.md`).
8. **How does an administrator log in?**  
   Via the standard customer login page (`/login`, e.g. `/login?next=/admin`) using `LoginForm` and Supabase Auth. There is no separate admin login page.
9. **Which administrative modules actually exist?**  
   Dashboard (`/admin`), Products (`/admin/products`, `/admin/products/new`, `/admin/products/[id]`), Categories (`/admin/categories`), Inventory (`/admin/inventory`), Orders (`/admin/orders`, `/admin/orders/[orderNumber]`), Customers (`/admin/customers`), Coupons (`/admin/coupons`), Enquiries (`/admin/enquiries`), Content (`/admin/content`), Settings (`/admin/settings`).
10. **Which modules work (code-verified)?**  
    All 13 implemented routes are database-backed via `createAuthClient()` and `src/app/admin/actions.ts` (24 server actions) with strict `requireStaffClient()` / `requireAdminClient()` guards and PostgreSQL RLS/RPCs. *(Live runtime execution against a local Supabase instance is currently blocked in this environment — see Section 4.)*
11. **Which modules require implementation?**  
    - `/admin/fragrances` (currently fragrances are seeded via `seed.sql` and selected in `/admin/products/new`, with no UI to create/edit fragrances).
    - `/admin/audit-logs` viewer (table + `log_admin_action` RPC exist, no UI page).
    - Wiring `store_settings` contact fields into `ContactPage` and `StoreFooter`.
12. **Which modules require external configuration?**  
    - **All `/admin/*` routes:** Require Supabase (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) + `product-images` Storage bucket for image uploads.
    - **Refund execution (`refundOrderAction`):** Requires `razorpayConfigured` (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`); fails safely with `?error=razorpay_not_configured` when absent.
13. **How are actual products published?**  
    Create or edit a product in `/admin/products/new` or `/admin/products/[id]`, add at least one active variant with `price_paise > 0` (`productIsPublishable()` check in `actions.ts` lines 106–118), then set `status` to `published`.
14. **How are variants and prices configured?**  
    In `/admin/products/new` (creates product + initial inactive variant via `admin_create_product_with_variant`) and `/admin/products/[id]` (`createVariantAction`, `updateVariantAction`, `adjustStockAction` with rupee-to-paise conversion and `price <= mrp` validation).
15. **How does product publication affect Add to Cart availability?**  
    `src/lib/catalogue.ts` (`getDatabaseCatalogue()` / `getProductBySlug()`) queries `products` where `status = 'published'` and filters `product_variants` where `active = true` and `price_paise > 0`. Once a published product has at least one active, priced variant, `ProductPurchasePanel` and `FragranceCard` automatically render price, variant selector, quantity selector, and `Add to Cart` (Razorpay is not required for Add to Cart).
16. **Can store settings remove the current contact information placeholders?**  
    **No — not without a small code change.** `/admin/settings` saves `contact_phone`, `contact_email`, `bulk_email`, `business_address`, and `business_hours` into `public.store_settings`, **but** `src/app/(store)/contact/page.tsx` and `src/components/layout/footer.tsx` currently read `business` from `src/lib/env.ts` (`NEXT_PUBLIC_CONTACT_*` / `NEXT_PUBLIC_BUSINESS_*` env vars), not from `store_settings`. (Only `StoreHeader` reads `store_settings` for `business_name`, `logo_url`, and `announcement_banner`.)
17. **What is required to access the admin dashboard locally?**  
    A local or isolated Supabase instance with all 17 migrations applied, `.env.local` configured with Supabase URL/keys, dev server restarted, a user account created via `/signup`, and an `'admin'` row inserted into `public.user_roles` (see `LOCAL_SUPABASE_SETUP.md` and `ADMIN_BOOTSTRAP_GUIDE.md`).
18. **What are the remaining security or functionality blockers?**  
    - Missing `.env.local` / Supabase instance.
    - `store_settings` contact fields not wired to `/contact` & footer.
    - No `/admin/fragrances` or `/admin/audit-logs` UI.
    - No live browser E2E verification against a seeded local Supabase DB yet.

---

## 2. Authentication, Authorization & Security Verification

- **Middleware / Proxy (`src/proxy.ts`):** Intercepts `/account/*` and `/admin/*` when `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set, redirecting unauthenticated users to `/login?next=...`. When unconfigured, it passes through to `AdminLayout`.
- **Layout Gate (`src/app/admin/layout.tsx`):**
  - Unconfigured Supabase → `AdminGate` (`"The store database is not configured in this environment."`).
  - Unauthenticated visitor → `AdminGate` (`"Sign in with an account that has an admin or staff role..."` + `Sign in` button).
  - Authenticated customer (no `admin`/`staff` role) → `AdminGate` (`denied = true`: `"Your account is signed in but does not have an admin or staff role..."`).
  - Staff user (`staff` in `user_roles`) → Allowed into `/admin`, but `Coupons` nav link is hidden (`adminOnly: true`), `Settings` & `Content` & `Customers` role management are read-only, and `requireAdminClient()` redirects staff to `/admin?error=admin_required` on admin-only actions (`updateSettingsAction`, `upsertContentAction`, `saveCouponAction`, `toggleCouponAction`, `deleteCouponAction`, `refundOrderAction`, `processDeletionRequestAction`, `updateCustomerRoleAction`).
  - Admin user (`admin` in `user_roles`) → Full access (`isSuperAdmin = true`).
- **Database Enforcement (`supabase/migrations/`):**
  - `user_roles` has RLS enabled: `roles_select_own` and `roles_admin_all` (`using (public.is_admin())`).
  - `handle_new_user()` always inserts `'customer'` only.
  - `updateCustomerRoleAction` blocks self-role modification (`self_role`) and removing the last admin (`last_admin`).
  - Service-role key (`SUPABASE_SERVICE_ROLE_KEY`) is restricted to `server-only` (`src/lib/supabase/public.ts`); all `/admin` pages and `actions.ts` use `createAuthClient()` (anon key + user session cookies), so PostgreSQL RLS and RPC role checks (`is_staff()` / `is_admin()`) are enforced on every query and mutation.

---

## 3. Local Browser Verification Status

- **Unconfigured Runtime (`http://localhost:3001/admin`):** Verified in headless Chromium — returns HTTP `200`, renders `AdminGate` with `"Admin access"` and `"The store database is not configured in this environment."`
- **Configured Local Supabase Browser Verification:** **BLOCKED** in this workspace environment because:
  1. `supabase` CLI and `psql` are not installed on the host.
  2. Local Docker ports `54321`–`54324` are currently occupied by an unrelated project (`supabase_*_Saladcode`), which must not be touched or modified.
  - Static code + migration verification was completed in full; live admin E2E verification remains pending until an isolated Supabase instance is provisioned per `LOCAL_SUPABASE_SETUP.md`.
