# Gurughantaal (Vasudhaiva) — Production Readiness Audit

**Phase:** 0 (Discovery, Architecture Mapping & Baseline)  
**Date:** 2026-12-07  
**Baseline Checks:** `npm run lint` (PASS), `npm run typecheck` (PASS), `npm test` (44/44 PASS), `npm run build` (PASS)

---

## 1. Functionality Status Matrix

| Domain | Classification | Evidence & Notes |
| --- | --- | --- |
| **Authentication** | **Complete** | Supabase SSR (`@supabase/ssr`) via `src/lib/supabase/auth.ts`, `src/lib/supabase/client.ts`, `src/proxy.ts` (Next.js 16 proxy middleware), `(auth)/login`, `(auth)/signup`, `(auth)/forgot-password`, `(auth)/reset-password`, `/auth/callback`, `/auth/signout`. `handle_new_user` trigger bootstraps `profiles`, `user_roles` (`customer`), `carts`, `wishlists`. |
| **Product Catalogue** | **Complete** | `src/lib/catalogue.ts`, `(store)/fragrances`, `(store)/products/[slug]`, `supabase/seed/seed.sql` (13 fragrances + draft products). Falls back to preview mode when Supabase env vars are absent. |
| **Product Variants** | **Complete** | `public.product_variants` with `sku`, `pack_label`, `mrp_paise`, `price_paise`, `tax_rate_bps`, `stock_available`, `stock_reserved`, `active`, `position`. Managed via `/admin/products/[id]`. |
| **Inventory** | **Incomplete / Buggy** | Reservation & consumption exist in `create_order` / `mark_payment_captured` / `release_expired_reservations`, but `mark_payment_captured` skips expired reservations (oversell risk), and admin `adjustStockAction` (`src/app/admin/actions.ts:247-300`) is non-atomic (read-modify-write). |
| **Cart** | **Complete** | Client-persisted Zustand store (`src/store/cart-store.ts`, key `vasudhaiva-cart-v1`) + server-authoritative pricing via `POST /api/cart/quote` (`src/lib/commerce/quote.ts`). Note: `public.carts` / `public.cart_items` tables exist in DB but are not synced by storefront. |
| **Wishlist** | **Complete** | `GET/POST /api/wishlist` (`src/app/api/wishlist/route.ts`) + `/account/wishlist` + `/wishlist`. Uses RLS-protected `wishlists` and `wishlist_items`. |
| **Coupons** | **Incomplete** | Percentage/fixed, min order, max discount, date window, usage limit, per-customer limit work in `quoteCart` and `create_order`. **Gap:** `applies_to_product_ids` and `applies_to_category_ids` exist on `public.coupons` but are ignored by admin UI, `quoteCart`, and `create_order`. |
| **Pricing** | **Complete** | Integer paise everywhere; `price_paise <= mrp_paise` enforced by DB constraint and admin validation; server-only pricing in `quoteCart` and `create_order`. |
| **Tax** | **Incomplete / Mismatched** | Variant `tax_rate_bps` is used for inclusive GST extraction `(price * bps) / (10000 + bps)`. **Gap:** `store_settings.tax_config` (`default_tax_rate_bps`, `prices_include_tax`) is editable in `/admin/settings` but completely ignored by `quoteCart`, `create_order`, and `orders_total_consistent` constraint. |
| **Shipping** | **Incomplete (MVP-acceptable if flat-rate)** | Flat-rate + free-shipping threshold from `store_settings` works in `quoteCart` and `create_order`. `POST /api/shipping/check` (`src/app/api/shipping/check/route.ts`) explicitly returns `serviceable: null` (no courier API/zone matrix). `store_settings.shipping_zones` is unused. |
| **Checkout** | **Complete** | `POST /api/checkout` (`src/app/api/checkout/route.ts`) validates Zod schema, rate-limits IP + email, calls `create_order` RPC with idempotency key, creates Razorpay order, and rolls back via `cancel_unpaid_order` on Razorpay failure. |
| **Payments** | **Incomplete / Buggy** | Razorpay order creation, `verify/route.ts` (HMAC + `payments.fetch`), and `webhook/route.ts` (`payment_events` idempotency) are implemented. **Critical bugs:** late payment capture after reservation expiry, webhook `refund.processed` bypassing `admin_record_refund` locking, and `verify/route.ts` rejecting expired-window payments even if captured. |
| **Orders** | **Complete** | `orders`, `order_items`, `order_addresses`, `order_status_history` (trigger-logged), guest access token (`SHA-256` + `timingSafeEqual` in `src/lib/commerce/orders.ts`), `/orders/[orderNumber]`, `/track-order` (`POST /api/orders/track`). |
| **Refunds** | **Incomplete / Buggy** | `refundOrderAction` (`src/app/admin/actions.ts:1030-1138`) calls Razorpay refund API *before* checking existing `refunds` sum or acquiring DB lock (concurrent double-refund risk). Webhook `refund.processed` updates `refunds`/`payments`/`orders` without row locks. |
| **Fulfilment** | **Incomplete** | `admin_update_fulfilment` RPC + `shipments` upsert in `updateOrderAction`. **Gap:** `shipments` lacks `UNIQUE(order_id)` while code assumes 1:1 via `.maybeSingle()` and `[0]`. |
| **Customer Accounts** | **Broken (in part)** | Profile, addresses, orders, wishlist work, **except**: `requestAccountDeletionAction` (`src/app/(store)/account/actions.ts:144`) inserts into `public.user_deletion_requests`, which has **no `GRANT` to `authenticated`**, causing runtime permission denied. `saveAddressAction` / `setDefaultAddressAction` also use non-atomic two-step updates. |
| **Administrative Operations** | **Incomplete** | `/admin` dashboard, products, variants, categories, inventory, orders, coupons, customers, enquiries, content, settings all exist. Missing `GRANT`s on `fragrances`, `stock_reservations`, `coupon_redemptions` for `authenticated`; non-atomic writes in `adjustStockAction`, `createProductAction`, `moveProductImageAction`, `updateOrderAction`. |
| **Invoices & Notification Logs** | **Missing (Unnecessary for MVP unless GST PDF required)** | `public.invoices` and `public.notification_logs` tables exist in schema and `pdf-lib` is in `package.json`, but neither table is written to anywhere in `src/`. |

---

## 2. Validated Database & Commerce Audit Findings

### P0 — Production Blockers

1. **P0-1: Late payment capture after reservation expiry (`mark_payment_captured`)**
   - **Affected files:** `supabase/migrations/202612040002_commerce_functions.sql` (`mark_payment_captured` L356–431, `release_expired_reservations` L504–542), `src/app/api/payments/razorpay/verify/route.ts` (L61–66), `src/app/api/payments/razorpay/webhook/route.ts` (L75–99).
   - **Root cause:** `release_expired_reservations()` marks `stock_reservations.status = 'expired'` and `orders.fulfilment_status = 'cancelled'` (leaving `orders.payment_status = 'pending'`). When a late `payment.captured` / `order.paid` webhook arrives, `mark_payment_captured` only loops over `stock_reservations where status = 'active'`. It finds 0 rows, skips `stock_available` decrement and `inventory_movements` insert, yet marks `payments.status = 'paid'`, `orders.payment_status = 'paid'`, and `orders.fulfilment_status = 'confirmed'`.
   - **Business impact:** Overselling (selling stock already released to another customer) and confirmed orders with zero inventory deduction.
   - **Proposed fix:** In `mark_payment_captured`, lock `orders` first (`FOR UPDATE`). If reservations are `expired` or `released`, re-verify and re-consume `stock_available >= qty` atomically (locking `product_variants` in sorted `variant_id` order); if stock is insufficient, record payment as captured/paid-needs-refund or raise a structured state (`NEEDS_MANUAL_REFUND` / auto-flag) rather than confirming an unfulfillable order without stock. Also reconcile `verify/route.ts` expiry check with actual Razorpay capture status.
   - **Acceptance criteria:** Late capture with available stock deducts `stock_available` and logs `inventory_movements`; late capture without stock never confirms fulfilment silently without stock deduction.

2. **P0-2: Concurrent refund race condition & un-locked webhook refund rollup**
   - **Affected files:** `src/app/admin/actions.ts` (`refundOrderAction` L1030–1138), `supabase/migrations/202612050001_admin_operations.sql` (`admin_record_refund` L404–508), `src/app/api/payments/razorpay/webhook/route.ts` (`refund.processed` L109–149).
   - **Root cause:** `refundOrderAction` calls `refundRazorpayPayment()` *before* checking existing `refunds` sum or acquiring a DB lock. Two concurrent admin submissions can both pass the `amount <= payment.amount_paise` check and trigger duplicate Razorpay refunds. Separately, `webhook/route.ts` upserts `refunds` and updates `payments`/`orders` without locking the `payments` or `orders` row.
   - **Business impact:** Double-refunding customers at Razorpay; inconsistent `payments.status` / `orders.payment_status`.
   - **Proposed fix:** Add a pre-flight DB RPC (`admin_initiate_refund` or advisory/row lock + `initiated` refund row with idempotency key) *before* calling Razorpay, then finalize via `admin_record_refund` / `admin_finalize_refund`. Route webhook `refund.processed` through a `SECURITY DEFINER` RPC that locks `orders` and `payments` `FOR UPDATE` before rolling up `refunds`.
   - **Acceptance criteria:** Concurrent refund attempts cannot exceed `payment.amount_paise`; webhook `refund.processed` and admin refunds serialize cleanly.

3. **P0-3: Non-atomic stock adjustments in admin**
   - **Affected files:** `src/app/admin/actions.ts` (`adjustStockAction` L247–300).
   - **Root cause:** Read-modify-write in JS (`select stock_available` -> `update stock_available = nextStock` -> `insert inventory_movements`), with manual rollback if the second query fails.
   - **Business impact:** Lost updates under concurrent `adjustStockAction` or concurrent `create_order` / `mark_payment_captured`, causing `stock_available` to diverge from `inventory_movements` or violate `stock_reserved <= stock_available`.
   - **Proposed fix:** Create a transactional `SECURITY DEFINER` RPC `admin_adjust_stock(p_variant_id, p_delta, p_reason, p_note)` that locks the `product_variants` row `FOR UPDATE`, validates `stock_available + p_delta >= stock_reserved`, updates `stock_available`, and inserts `inventory_movements` in one transaction.
   - **Acceptance criteria:** Concurrent stock adjustments serialize via row lock; `stock_available` and `inventory_movements` never diverge.

4. **P0-4: Inconsistent database locking order (deadlock risk)**
   - **Affected files:** `supabase/migrations/202612040002_commerce_functions.sql`, `supabase/migrations/202612050001_admin_operations.sql`.
   - **Root cause:** `create_order` locks `product_variants` in unsorted client JSON order, then `coupons`, then inserts `orders`. `mark_payment_captured` locks `payments` -> `orders` -> `stock_reservations` -> `product_variants`. `release_expired_reservations` locks `stock_reservations` -> `product_variants` -> `orders`. `admin_cancel_order` locks `orders` -> `stock_reservations` -> `product_variants`.
   - **Business impact:** PostgreSQL deadlocks (`40P01`) under concurrent checkout + payment capture + cron expiry.
   - **Proposed fix:** Standardize canonical lock order across all commerce RPCs: `orders` -> `payments` -> `stock_reservations` -> `product_variants` (always `ORDER BY variant_id`) -> `coupons`. In `create_order`, sort `p_items` by `variant_id` before locking `product_variants`.
   - **Acceptance criteria:** All multi-row `product_variants` locks occur in deterministic `variant_id` order; parent `orders` locked before child `stock_reservations`/`payments` wherever `orders` already exists.

5. **P0-5: Missing explicit `GRANT`s on RLS-enabled tables**
   - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql` (L1026–1040), `supabase/migrations/202612050001_admin_operations.sql` (L519–536), `src/app/(store)/account/actions.ts` (L144).
   - **Root cause:**
     - `public.user_deletion_requests`: RLS policies exist, but **no `GRANT SELECT, INSERT, UPDATE` to `authenticated`**. `requestAccountDeletionAction` fails at runtime with `permission denied`.
     - `public.fragrances`: only `GRANT SELECT` exists; `fragrances_staff_write` policy has no `INSERT, UPDATE, DELETE` grant.
     - `public.coupon_redemptions`: `coupon_redemptions_own_read` policy exists, but **no `GRANT SELECT` to `authenticated`**.
     - `public.stock_reservations`: `stock_reservations_staff_read` policy exists, but **no `GRANT SELECT` to `authenticated`**.
   - **Business impact:** Account deletion requests fail completely; staff/customer reads on `coupon_redemptions` / `stock_reservations` and staff writes on `fragrances` fail if queried via authenticated client.
   - **Proposed fix:** Add explicit `GRANT`s in a new incremental migration.
   - **Acceptance criteria:** `requestAccountDeletionAction` succeeds for authenticated users; all tables with `authenticated` RLS policies have matching table-level `GRANT`s.

---

### P1 — Commercial Launch Requirements

6. **P1-1: Shipment cardinality mismatch**
   - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql` (L473–487), `src/app/admin/actions.ts` (`updateOrderAction` L355–379), `src/app/api/orders/[orderNumber]/route.ts` (L92), `src/app/api/orders/track/route.ts` (L58).
   - **Root cause:** `shipments` allows multiple rows per `order_id`, but `updateOrderAction` uses `.maybeSingle()` (throws if >1 row) and API routes take `[0]`.
   - **Proposed fix:** Add `UNIQUE (order_id)` on `public.shipments` (for MVP 1:1 order-to-shipment) or make `updateOrderAction` / APIs explicitly handle 1:1 via `upsert(..., { onConflict: 'order_id' })`.
   - **Acceptance criteria:** `shipments.order_id` is unique; shipment updates are idempotent.

7. **P1-2: Coupon scope mismatch (`applies_to_product_ids` / `applies_to_category_ids`)**
   - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql` (L551–552), `supabase/migrations/202612040002_commerce_functions.sql` (L198–240), `src/lib/commerce/quote.ts` (L155–193), `src/app/admin/actions.ts` (`saveCouponAction` L885–953).
   - **Root cause:** Schema defines `applies_to_product_ids` and `applies_to_category_ids`, but neither `quoteCart` nor `create_order` checks them, and `saveCouponAction` does not persist them.
   - **Proposed fix:** Either enforce product/category scope in both `quoteCart` and `create_order` (computing discount only on eligible lines) and expose in `/admin/coupons`, or explicitly document and constrain coupons as cart-wide for MVP. (Recommended: enforce in `quoteCart` + `create_order` so DB schema and runtime match.)
   - **Acceptance criteria:** Scoped coupons only discount eligible items and reject carts with no eligible items.

8. **P1-3: Tax configuration mismatch (`store_settings.tax_config`)**
   - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql` (L322, L627), `supabase/migrations/202612040002_commerce_functions.sql` (L168–171, L252), `src/lib/commerce/quote.ts` (L126–128, L207), `src/app/admin/settings/page.tsx` (L43–44).
   - **Root cause:** `/admin/settings` lets admins configure `default_tax_rate_bps` and `prices_include_tax`, but `quoteCart` and `create_order` hardcode tax-inclusive calculation using `product_variants.tax_rate_bps` only, and `orders_total_consistent` (`total_paise = subtotal_paise - discount_paise + shipping_paise`) forbids tax-exclusive totals.
   - **Proposed fix:** Align `store_settings.tax_config`, `quoteCart`, `create_order`, and `orders_total_consistent` (e.g., use `default_tax_rate_bps` as fallback when variant `tax_rate_bps` is 0 or clearly enforce GST-inclusive pricing in India MVP and remove/lock the misleading `prices_include_tax = false` toggle until tax-exclusive is supported).
   - **Acceptance criteria:** Admin tax settings and checkout/order calculations are 100% consistent.

9. **P1-4: Missing database constraints**
   - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql`.
   - **Root cause:** `orders.coupon_id` lacks `REFERENCES public.coupons(id) ON DELETE SET NULL`; `order_items.tax_rate_bps` lacks `CHECK (tax_rate_bps BETWEEN 0 AND 5000)`; `refunds` lacks a DB-level guard against over-refunding outside `admin_record_refund`; `payments` lacks `CHECK (status <> 'paid' OR (captured = true AND captured_at IS NOT NULL))`.
   - **Proposed fix:** Add incremental non-destructive constraints (`NOT VALID` + `VALIDATE CONSTRAINT` where appropriate) and a `BEFORE INSERT OR UPDATE` trigger on `refunds` enforcing `SUM(amount_paise) <= payment.amount_paise`.
   - **Acceptance criteria:** Invalid states are rejected by PostgreSQL regardless of caller.

10. **P1-5: Missing database indexes**
    - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql`.
    - **Root cause:** Missing indexes on `order_items(variant_id)`, `order_items(product_id)`, `stock_reservations(variant_id)`, `refunds(payment_id)`, `coupon_redemptions(coupon_id, email)`, `coupon_redemptions(user_id)`, `payment_events(provider_payment_id)`, `orders(email)`, `contact_enquiries(assigned_to)`.
    - **Proposed fix:** Add `CREATE INDEX IF NOT EXISTS` in an incremental migration.
    - **Acceptance criteria:** All FK columns and hot query predicates have supporting indexes.

11. **P1-6: Non-atomic application writes**
    - **Affected files:** `src/app/admin/actions.ts` (`createProductAction` L568–614, `moveProductImageAction` L809–811, `updateOrderAction` L334–379), `src/app/(store)/account/actions.ts` (`saveAddressAction` L85–107, `setDefaultAddressAction` L131–136).
    - **Root cause:** Multi-step mutations executed as separate Supabase REST calls without a DB transaction.
    - **Proposed fix:** Wrap multi-step writes in `SECURITY DEFINER` RPCs (e.g. `admin_create_product_with_variant`, `admin_swap_product_image_positions`, `set_default_address`).
    - **Acceptance criteria:** No partial writes or orphaned records on mid-operation failure.

12. **P1-7: Unsafe cascading deletes on `orders` children**
    - **Affected files:** `supabase/migrations/202612040001_initial_schema.sql` (`stock_reservations`, `coupon_redemptions`, `order_items`, `order_addresses`, `shipments`, `order_status_history`).
    - **Root cause:** `ON DELETE CASCADE` on `stock_reservations(order_id)` and `coupon_redemptions(order_id)` would silently delete active reservations/redemptions without decrementing `product_variants.stock_reserved` or `coupons.usage_count` if an unpaid order were ever deleted.
    - **Proposed fix:** Change to `ON DELETE RESTRICT` (or add `BEFORE DELETE` cleanup triggers) and enforce that orders are cancelled, never hard-deleted.
    - **Acceptance criteria:** Deleting an order with active reservations/redemptions is blocked or cleanly reconciled.

---

### P2 — Post-MVP Improvements

13. **P2-1: DB-backed cart sync for authenticated users (`carts` / `cart_items`)**
    - Currently `carts` and `cart_items` are created on signup (`handle_new_user`), but storefront uses `localStorage` (`useCartStore`) exclusively.
14. **P2-2: PDF GST Invoice generation (`invoices` table + `pdf-lib`)**
    - `public.invoices` and `pdf-lib` exist, but no invoice generator or download route is implemented.
15. **P2-3: Persistent notification log (`notification_logs`) & retry queue**
    - `public.notification_logs` exists, but `sendTransactionalEmail` (`src/lib/notifications/email.ts`) fires and forgets without recording into `notification_logs`.
16. **P2-4: Live PIN-code serviceability & shipping zones**
    - `POST /api/shipping/check` returns `serviceable: null`; `store_settings.shipping_zones` is unused.
17. **P2-5: Vitest ESM config warning**
    - `vitest.config.ts` emits a Vite CJS-loading-ESM warning (`vitest.config.ts:1:1`).

---

### P3 — Out of Scope for MVP

- Multi-warehouse / multi-shipment split fulfilment.
- International currency / multi-country shipping (schema enforces `INR` and `India`).
- Automated courier AWB generation (Shiprocket/Delhivery API).
