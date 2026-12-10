# Gurughantaal (Vasudhaiva) — Concurrency & Locking Architecture

**Last Updated:** 2026-12-08  
**Phase:** 2 (Transactional Commerce, Inventory Integrity & Concurrency Hardening)

---

## 1. Canonical Lock Hierarchy

All existing-order mutations acquire row-level locks (`FOR UPDATE`) in the following strict order:

1. `public.orders` (parent row)
2. `public.payments` (ordered by `id ASC`)
3. `public.stock_reservations` (ordered by `variant_id ASC`)
4. `public.product_variants` (ordered by `variant_id ASC` / `id ASC`)
5. `public.coupon_redemptions`
6. `public.coupons` (explicit `FOR UPDATE` or via `coupon_redemptions_usage_sync` trigger)

### New Order Creation (`create_order`)
- Locks `public.product_variants` in deterministic `variant_id ASC` order regardless of client JSON item order.
- Locks `public.coupons` (if a coupon is applied).
- Inserts brand-new `orders`, `order_addresses`, `order_items`, `stock_reservations`, and `coupon_redemptions` rows. Because the `orders` row is newly created in the same transaction, no other transaction can hold a lock on it before `create_order` commits.

### Background Expiration (`release_expired_reservations`)
- Selects candidate `orders` with expired `active` reservations and locks `public.orders` first using `FOR UPDATE OF o SKIP LOCKED` in `o.id ASC` order.
- Any order currently locked by `mark_payment_captured`, `cancel_unpaid_order`, or `admin_cancel_order` is skipped and remains eligible for the next cron run.
- Inside each locked order, locks `stock_reservations` and `product_variants` in `variant_id ASC` order, then updates `orders` and `coupon_redemptions`.

---

## 2. Refund Locking Protocol & Remaining Phase 5 Scope

- `admin_record_refund` and `process_refund_webhook` both lock `public.orders` -> `public.payments` -> `public.refunds`.
- Webhook `refund.processed` in `/api/payments/razorpay/webhook` now routes through `public.process_refund_webhook` (`SECURITY DEFINER`, `service_role` only) rather than performing unlocked REST updates.
- **Remaining P0 Blocker (Phase 5):** `refundOrderAction` in `src/app/admin/actions.ts` still calls `refundRazorpayPayment()` *before* acquiring a DB lock or inserting an `'initiated'` refund reservation row. Complete pre-flight refund reservation (`admin_initiate_refund` / `admin_finalize_refund`), retry, and provider reconciliation belong to Phase 5.

---

## 3. Verified Concurrency Tests (`supabase/tests/phase2_concurrency_test.mjs`)

All 8 multi-connection overlapping-transaction tests passed on both fresh (`vasudhaiva_phase2_fresh`) and upgraded (`vasudhaiva_phase2_upgrade`) PostgreSQL 17 databases with bounded timeouts (`statement_timeout = '5s'`, `lock_timeout = '4s'`):

1. Concurrent last-unit purchase (1 succeeded, 1 rejected `INSUFFICIENT_STOCK`).
2. Simultaneous `admin_adjust_stock` (`10 + 5 + 7 = 22`).
3. Checkout concurrent with `admin_adjust_stock` decrease (serialized without oversell).
4. Multi-item `create_order` with reversed variant input order (zero deadlocks).
5. Concurrent `mark_payment_captured` and `release_expired_reservations` (serialized cleanly).
6. Concurrent `admin_cancel_order` and `release_expired_reservations` (zero deadlocks).
7. Concurrent `admin_swap_product_image_positions` (zero unique constraint violations).
8. Concurrent `set_default_address` for the same customer (single default preserved).

---

## 4. Verified Phase 3 Coupon Concurrency Tests (`supabase/tests/phase3_concurrency_test.mjs`)

All 7 multi-connection overlapping-transaction tests passed on both fresh (`vasudhaiva_phase3_fresh`) and upgraded (`vasudhaiva_phase3_upgrade`) PostgreSQL 17 databases:

1. Concurrent last-use global coupon limit (`usage_limit = 1`: 1 won, 1 `COUPON_EXHAUSTED`).
2. Concurrent per-customer coupon limit (`per_customer_limit = 1`: 1 won, 1 `COUPON_PER_CUSTOMER_LIMIT`).
3. Concurrent `mark_payment_captured` and `release_expired_reservations` with coupon (`paid|confirmed|applied|1`).
4. Duplicate `mark_payment_captured` and duplicate `cancel_unpaid_order` release keep `coupons.usage_count` exact.
5. Late payment after coupon release when capacity remains available reacquires coupon cleanly.
6. Late payment after coupon release when global limit is exhausted preserves captured payment & snapshot, keeps `usage_count` within limit, and flags `reconciliation_required = true` (`COUPON_EXHAUSTED`).
7. Late payment after coupon release when coupon is disabled flags `reconciliation_required = true` (`COUPON_DISABLED`).
