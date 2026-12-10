# Gurughantaal (Vasudhaiva) — Current Architecture

**Phase:** 0 (Reverse-Engineered As-Is Architecture)  
**Stack:** Next.js `16.5.0` (App Router, Turbopack), React `19.3.1`, TypeScript `5`, Tailwind CSS `4.3.3`, Zustand `5.1.0`, Zod `4.6.7`, Supabase (`@supabase/ssr` `0.12.7`, `@supabase/supabase-js` `2.120.0`), Razorpay `2.9.8`, Resend `6.41.0`.

---

## 1. High-Level Topology (Modular Monolith)

```
Browser (React 19 + Zustand Cart)
  │
  ├── Storefront Pages ──► Next.js App Router (`src/app/(store)/*`)
  ├── Auth Pages       ──► `src/app/(auth)/*` + `/auth/callback`, `/auth/signout`
  ├── Admin Pages      ──► `src/app/admin/*` (Server Components + Server Actions)
  └── API Routes       ──► `src/app/api/*` (Node.js runtime)
        │
        ├── Supabase Auth / RLS Client (`createAuthClient` via cookies)
        ├── Supabase Public Client (`createPublicClient` via anon key)
        └── Supabase Service-Role Client (`createAdminClient`, server-only)
              │
              ▼
        Supabase PostgreSQL (3 migrations, 32 tables, RLS + SECURITY DEFINER RPCs)
              │
              ├──► Razorpay API (Orders, Payments Fetch, Refunds, Webhooks)
              └──► Resend API (Transactional Emails)
```

---

## 2. Routing & Boundary Map

- **Proxy Middleware (`src/proxy.ts`):** Refreshes Supabase SSR session cookies on page requests and redirects unauthenticated users away from `/account/*` and `/admin/*` to `/login?next=...`.
- **Storefront (`src/app/(store)/`):**
  - Public: `/`, `/fragrances`, `/products/[slug]`, `/about`, `/why-vasudhaiva`, `/why-guru-ghantaal`, `/contact`, `/bulk-orders`, `/policies/[slug]`, `/cart`, `/wishlist`, `/checkout`, `/orders/[orderNumber]`, `/track-order`.
  - Authenticated: `/account`, `/account/profile`, `/account/addresses`, `/account/orders`, `/account/orders/[orderNumber]`, `/account/wishlist`.
- **Admin (`src/app/admin/`):**
  - Protected by `src/app/admin/layout.tsx` (`getCurrentProfile()` -> `isAdmin` = `admin` or `staff` role; `isSuperAdmin` = `admin` role).
  - Pages: `/admin` (metrics), `/admin/products`, `/admin/products/new`, `/admin/products/[id]`, `/admin/categories`, `/admin/inventory`, `/admin/orders`, `/admin/orders/[orderNumber]`, `/admin/coupons`, `/admin/customers`, `/admin/enquiries`, `/admin/content`, `/admin/settings`.
  - Mutations: Server Actions in `src/app/admin/actions.ts` using the authenticated user's Supabase client (RLS + `SECURITY DEFINER` RPCs).
- **API Endpoints (`src/app/api/`):**
  - `GET /api/health` — env configuration status.
  - `POST /api/cart/quote` — server-authoritative cart pricing (`quoteCart`).
  - `POST /api/checkout` — rate-limited order creation (`create_order` RPC) + Razorpay order creation.
  - `POST /api/payments/razorpay/order` — retry/fetch Razorpay order for unpaid order.
  - `POST /api/payments/razorpay/verify` — HMAC signature + `payments.fetch` + `mark_payment_captured` RPC.
  - `POST /api/payments/razorpay/webhook` — HMAC webhook verification, `payment_events` dedup, `mark_payment_captured` / `mark_payment_failed` / `refund.processed`.
  - `GET /api/orders/[orderNumber]` — authenticated user or SHA-256 guest token order view.
  - `POST /api/orders/track` — rate-limited order tracking by `order_number` + `email`.
  - `GET/POST /api/wishlist` — authenticated wishlist toggle.
  - `POST /api/contact` — rate-limited contact enquiry persistence + Resend acknowledgement.
  - `POST /api/shipping/check` — PIN validation (returns `serviceable: null`).
  - `GET/POST /api/cron/release-reservations` — `CRON_SECRET`-protected `release_expired_reservations` RPC.

---

## 3. Database Schema & RPC Architecture

- **Migrations:**
  1. `202612040001_initial_schema.sql` (1,069 lines): 15 enums, 32 tables, triggers (`set_updated_at`, `log_order_status_change`, `handle_new_user`), RLS policies on all 32 tables, storage buckets (`product-images`, `private-documents`).
  2. `202612040002_commerce_functions.sql` (605 lines): `service_role`-only `SECURITY DEFINER` RPCs: `consume_rate_limit`, `create_order`, `mark_payment_captured`, `mark_payment_failed`, `release_expired_reservations`, `cancel_unpaid_order`.
  3. `202612050001_admin_operations.sql` (536 lines): `sync_coupon_usage_on_release` trigger, `authenticated` `SECURITY DEFINER` RPCs (`log_admin_action`, `admin_dashboard_metrics`, `admin_customer_overview`, `admin_cancel_order`, `admin_update_fulfilment`, `admin_record_refund`), and explicit `GRANT`s (including column-level `UPDATE` on `orders` for staff).
  4. `202612080001`–`202612080003` (Phase 1): Grants, RLS policy split, 11 indexes, FKs, `RESTRICT` deletes, `shipments` 1:1 uniqueness, and state consistency checks.
  5. `202612080004`–`202612080007` (Phase 2): Canonical lock-order hardening, safe late payment capture (`mark_payment_captured` Scenarios A–F + `reconciliation_required`), locked `process_refund_webhook`, `admin_adjust_stock`, `admin_create_product_with_variant`, `admin_swap_product_image_positions`, and `set_default_address`.
  6. `202612080008`–`202612080009` (Phase 3): Single-source authoritative pricing (`_compute_cart_pricing` + `quote_cart` + `create_order`), coupon product/category scoping & deterministic item allocation, post-discount GST-inclusive tax extraction, quote-drift detection (`p_expected_total_paise`), and late-payment coupon reacquisition checks.

---

## 4. Security & Configuration Posture

- **HTTP Security Headers (`next.config.ts`):** CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production, `poweredByHeader: false`.
- **Origin & Rate Limiting:** `isSameOrigin(request)` on state-changing API routes; PostgreSQL-backed `consume_rate_limit` on `/api/checkout`, `/api/payments/razorpay/verify`, `/api/orders/track`, `/api/contact`.
- **Testing Infrastructure:**
  - Unit: Vitest `5.1.2` (`src/lib/__tests__/*.test.ts`, 44 tests passing).
  - E2E: Playwright `1.65.2` (`e2e/smoke.spec.ts`).
  - SQL: `supabase/tests/admin_operations_test.sql` + `harness_stub.sql`.
