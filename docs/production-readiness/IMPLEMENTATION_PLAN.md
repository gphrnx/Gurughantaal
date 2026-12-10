# Gurughantaal (Vasudhaiva) — Dependency-Aware Implementation Plan

**Phase:** 0 (Planning Output)  
**Rule:** Execute one phase at a time; never modify previously applied migrations; use incremental, non-destructive SQL migrations.

---

## Phase Dependency Graph

```
Phase 1: Database Integrity, Locking, Grants & Constraints (Foundation)
   │
   ├──► Phase 2: Payment, Reservation & Refund Concurrency Hardening
   │       │
   │       └──► Phase 3: Admin Atomicity, Coupon Scope & Tax Consistency
   │               │
   │               └──► Phase 4: Verification, Concurrency Tests & Go-Live Readiness
```

---

## Phase 1 — Database Integrity, Grants, Indexes & Constraints (P0/P1) — **DONE**
**Dependencies:** None (foundation for all subsequent phases).  
**Implemented (`202612080001`, `202612080002`, `202612080003`):**
- Fixed missing explicit `GRANT`s (`user_deletion_requests`, `fragrances`, `coupon_redemptions`, `stock_reservations`), granted `is_staff()` to `anon` for public RLS, split `content_admin_write` to prevent `anon` `is_admin()` evaluation, and tightened trigger function `PUBLIC` revokes.
- Added 11 missing FK and query-path indexes.
- Added `orders.coupon_id` FK (`ON DELETE SET NULL`), `ON DELETE RESTRICT` on `stock_reservations(order_id)` and `coupon_redemptions(order_id)`, `UNIQUE(order_id)` on `shipments`, and row-level payment/refund/order_item consistency constraints.

## Phase 2 — Transactional Commerce, Inventory Integrity & Concurrency Hardening (P0) — **DONE**
**Dependencies:** Phase 1.  
**Implemented (`202612080004`–`202612080007`):**
- Standardized canonical row-locking order (`orders` -> `payments` -> `stock_reservations` -> `product_variants` sorted by `variant_id` -> `coupon_redemptions` -> `coupons`) across `create_order`, `mark_payment_captured`, `mark_payment_failed`, `release_expired_reservations`, `cancel_unpaid_order`, `admin_cancel_order`, `admin_record_refund`, and `process_refund_webhook`.
- Fixed `mark_payment_captured` to handle active reservations (A), expired reservations with sufficient stock (B), expired reservations with insufficient stock (C, flagged `reconciliation_required`), explicitly cancelled orders (D), duplicate captures (E), and unexpected second provider captures (F).
- Updated `/api/payments/razorpay/verify` and `/api/payments/razorpay/webhook` (`process_refund_webhook` RPC + reconciliation-aware verify response).
- Replaced non-atomic admin/account writes with transactional RPCs: `admin_adjust_stock`, `admin_create_product_with_variant`, `admin_swap_product_image_positions` (+ `CHECK (position >= 0)`), and `set_default_address`; reordered `deleteProductImageAction` to delete DB record before storage removal.
- **Deferred to Phase 5:** Pre-flight refund reservation lifecycle (`admin_initiate_refund` / `admin_finalize_refund`) in `refundOrderAction`.

## Phase 3 — Pricing, Coupons, Tax & Shipping Integrity (P1) — **DONE**
**Dependencies:** Phase 1 & Phase 2.  
**Implemented (`202612080008`–`202612080009`):**
- Unified cart quotation (`quote_cart`) and order creation (`create_order`) on a single PostgreSQL pricing engine (`_compute_cart_pricing`) with `bigint` overflow guards, quote-drift detection (`p_expected_total_paise` -> `QUOTE_CHANGED`), and immutable order snapshots.
- Implemented product & category coupon scoping (`applies_to_product_ids`, `applies_to_category_ids`) in `_compute_cart_pricing`, `/admin/coupons`, and `saveCouponAction`, with deterministic Hamilton/largest-remainder item-level discount allocation (`order_items.discount_paise`).
- Enforced tax-inclusive GST pricing (`orders.tax_mode = 'inclusive'`, `settings_prices_include_tax`, `orders_tax_within_net`), post-discount GST extraction, read-only tax-mode indicator in `/admin/settings`, and bounded shipping validation.
- Hardened late payment coupon reacquisition in `mark_payment_captured` to validate coupon limits, expiry, active status, and scope before re-applying, flagging `reconciliation_required` when unavailable.

## Phase 4 — Automated Tests, E2E & Go-Live Verification
**Dependencies:** Phases 1–3.  
**Scope:**
- Unit & integration tests for quote pricing, coupon scoping, refund validation, and webhook signature/idempotency.
- SQL tests in `supabase/tests/` covering late capture, concurrent refunds, stock adjustment atomicity, and grants.
- Update `docs/GO-NO-GO.md` and run full `lint`, `typecheck`, `test`, `build`, and E2E smoke checks.
