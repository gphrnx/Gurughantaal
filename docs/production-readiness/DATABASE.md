# Gurughantaal (Vasudhaiva) — Database Foundation & Phase 1 Record

**Last Updated:** 2026-12-08  
**Postgres Target:** PostgreSQL 17 (verified in `vasudhaiva-pg` Docker `postgres:17-alpine`)

---

## 1. Migration Inventory

| Migration | Purpose | Locking & Compatibility Notes |
| --- | --- | --- |
| `202612040001_initial_schema.sql` | Initial 32 tables, 15 enums, RLS, triggers, storage buckets | Previously applied (unmodified). |
| `202612040002_commerce_functions.sql` | `service_role` transactional commerce RPCs | Previously applied (unmodified). |
| `202612050001_admin_operations.sql` | Admin RPCs, audit logging, initial explicit grants | Previously applied (unmodified). |
| `202612080001_grants_and_rls_functions.sql` | Missing least-privilege `GRANT`s, `anon` `is_staff()` fix, `content_admin_*` policy split, trigger `REVOKE` | Metadata/privilege changes only; non-blocking on data. |
| `202612080002_missing_indexes.sql` | 11 missing FK and query-path indexes | Uses `CREATE INDEX IF NOT EXISTS` (standard migration transaction block). Acquires `SHARE` lock per table during build. For large production tables, pre-create `CONCURRENTLY` outside a transaction. |
| `202612080003_integrity_and_constraints.sql` | Precondition checks, `orders.coupon_id` FK, `ON DELETE RESTRICT` on `stock_reservations`/`coupon_redemptions`, `shipments` `UNIQUE(order_id)`, payment/order_item/refund constraints | Uses staged `NOT VALID` + `VALIDATE CONSTRAINT` for FKs and `CHECK`s (`SHARE ROW EXCLUSIVE` briefly, then `SHARE UPDATE EXCLUSIVE`). `shipments_order_id_unique` takes `ACCESS EXCLUSIVE` while building the unique index. |
| `202612080004_commerce_lock_order_hardening.sql` | Adds `orders.cancellation_source`; hardens canonical lock order across `create_order`, `mark_payment_failed`, `release_expired_reservations`, `cancel_unpaid_order`, `admin_cancel_order`; adds locked `process_refund_webhook` | `CREATE OR REPLACE FUNCTION` + additive nullable column. |
| `202612080005_safe_payment_capture_and_reconciliation.sql` | Adds `orders.reconciliation_*` columns, partial index `orders_reconciliation_required_idx`, `inventory_movements.stock_before`, and safe `mark_payment_captured` (Scenarios A–F) | Additive columns + `NOT VALID`/`VALIDATE` check + `CREATE OR REPLACE FUNCTION`. |
| `202612080006_atomic_inventory_adjustment.sql` | Adds `admin_adjust_stock` (`SECURITY DEFINER`, `is_staff()`, row-locked, atomic `inventory_movements` + `audit_logs`) | Function creation + least-privilege `authenticated` grant. |
| `202612080007_atomic_product_image_and_address_ops.sql` | Adds `admin_create_product_with_variant`, `admin_swap_product_image_positions`, `product_images_position_nonnegative` (`position >= 0`), and `set_default_address` | Function creations + `NOT VALID`/`VALIDATE` check on `product_images`. |
| `202612080008_authoritative_pricing_and_coupon_scope.sql` | Adds `orders.tax_mode`, `order_items.discount_paise`, `orders_tax_mode_inclusive`, `orders_tax_within_net`, `order_items_discount_bounds`, `settings_prices_include_tax`; creates `_compute_cart_pricing` & `quote_cart`; updates `create_order` with `p_expected_total_paise` | Additive columns + `NOT VALID`/`VALIDATE` checks + function replacements. |
| `202612080009_late_payment_coupon_reacquisition.sql` | Updates `mark_payment_captured` to validate coupon eligibility/capacity on late capture after release and flag `reconciliation_required` on exhausted/disabled/expired/scope-changed coupons | Function replacement only; preserves canonical lock order. |

---

## 2. Grants & `SECURITY DEFINER` Audit (Phase 1)

- **Added Grants (`authenticated`):**
  - `public.user_deletion_requests`: `SELECT, INSERT, UPDATE` (RLS `deletion_requests_own`, `deletion_requests_insert`, `deletion_requests_admin` enforce ownership/admin).
  - `public.fragrances`: `INSERT, UPDATE, DELETE` (RLS `fragrances_staff_write` enforces `is_staff()`).
  - `public.coupon_redemptions`: `SELECT` (RLS `coupon_redemptions_own_read` enforces `user_id = auth.uid() or is_staff()`; writes remain `SECURITY DEFINER` / `service_role` only).
  - `public.stock_reservations`: `SELECT` (RLS `stock_reservations_staff_read` enforces `is_staff()`).
- **RLS & Function Fixes:**
  - `GRANT EXECUTE ON FUNCTION public.is_staff() TO anon`: Required because public catalogue/content RLS policies (`fragrances_public_read`, `categories_public_read`, `products_public_read`, `variants_public_read`, `images_public_read`, `content_public_read`) evaluate `public.is_staff()` in their `USING` clause. Returns `false` when `auth.uid()` is `NULL`.
  - `content_pages` policy split: Replaced `content_admin_write` (`FOR ALL` using `is_admin()`) with `content_admin_insert`, `content_admin_update`, `content_admin_delete` so `anon` `SELECT`s never evaluate `public.is_admin()`.
  - Revoked `PUBLIC` execute on trigger functions `set_updated_at()`, `log_order_status_change()`, `handle_new_user()`.

---

## 3. Indexes Added (`202612080002_missing_indexes.sql`)

| Index | Table & Columns | Purpose |
| --- | --- | --- |
| `order_items_variant_idx` | `order_items (variant_id)` | FK `ON DELETE RESTRICT` check on `product_variants` |
| `order_items_product_idx` | `order_items (product_id)` | FK `ON DELETE RESTRICT` check on `products` |
| `stock_reservations_variant_idx` | `stock_reservations (variant_id)` | FK `ON DELETE RESTRICT` check on `product_variants` |
| `refunds_payment_idx` | `refunds (payment_id)` | FK `ON DELETE RESTRICT` + `admin_record_refund` / webhook sum lookup |
| `orders_email_idx` | `orders (email)` | Customer order lookups by email |
| `wishlist_items_product_idx` | `wishlist_items (product_id)` | FK `ON DELETE CASCADE` check on `products` |
| `inventory_movements_reference_idx` | `inventory_movements (reference_type, reference_id) WHERE reference_id IS NOT NULL` | Order/manual movement audit lookups |
| `coupon_redemptions_coupon_email_idx` | `coupon_redemptions (coupon_id, email) WHERE status IN ('reserved', 'applied')` | `create_order` per-customer coupon usage count check |
| `payment_events_provider_payment_idx` | `payment_events (provider_payment_id) WHERE provider_payment_id IS NOT NULL` | Webhook event lookup by Razorpay payment ID |
| `coupon_redemptions_user_idx` | `coupon_redemptions (user_id) WHERE user_id IS NOT NULL` | User redemption lookups |
| `contact_enquiries_assigned_idx` | `contact_enquiries (assigned_to) WHERE assigned_to IS NOT NULL` | Staff-assigned enquiry lookups |

---

## 4. Constraints Added (`202612080003_integrity_and_constraints.sql`)

- `orders_coupon_id_fkey`: `FOREIGN KEY (coupon_id) REFERENCES public.coupons(id) ON DELETE SET NULL` (preserves historical `orders.coupon_code`).
- `stock_reservations_order_id_fkey`: Changed from `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
- `coupon_redemptions_order_id_fkey`: Changed from `ON DELETE CASCADE` to `ON DELETE RESTRICT`.
- `shipments_order_id_unique`: `UNIQUE (order_id)` (enforces 1:1 order-to-shipment for MVP).
- `shipments_delivery_window_check`: `estimated_delivery_from IS NULL OR estimated_delivery_to IS NULL OR estimated_delivery_to >= estimated_delivery_from`.
- `payments_captured_consistency`: `status NOT IN ('paid', 'partially_refunded', 'refunded') OR (captured = true AND captured_at IS NOT NULL)`.
- `payments_provider_payment_required_when_paid`: `status NOT IN ('paid', 'partially_refunded', 'refunded') OR provider_payment_id IS NOT NULL`.
- `payments_failed_at_consistency`: `status <> 'failed' OR failed_at IS NOT NULL`.
- `order_items_tax_rate_bounds`: `tax_rate_bps BETWEEN 0 AND 5000`.
- `refunds_processed_at_consistency`: `status <> 'processed' OR processed_at IS NOT NULL`.

---

## 5. Production Migration Prerequisites & Recovery

- **Prerequisites:**
  1. Run precondition checks on production (0 orphaned `orders.coupon_id`, 0 duplicate `shipments.order_id`, 0 invalid `payments`/`refunds`/`order_items` rows).
  2. For large tables, optionally pre-create the indexes in `202612080002` using `CREATE INDEX CONCURRENTLY` outside a transaction.
  3. Take a logical backup/snapshot before applying `202612080001`–`202612080003`.
- **Recovery / Rollback:**
  - All Phase 1 migrations are additive/constraint-based and preserve all data. To roll back `202612080003`, drop the added constraints and restore `ON DELETE CASCADE` if required; to roll back `202612080002`, `DROP INDEX IF EXISTS ...`; to roll back `202612080001`, revoke the added grants.
