# Gurughantaal (Vasudhaiva) — Coupon Eligibility, Allocation & Concurrency

**Last Updated:** 2026-12-08  
**Phase:** 3 (Pricing, Coupons, Tax and Shipping Integrity)

---

## 1. Eligibility Rules

Evaluated identically in `quote_cart()` and `create_order()` via `_compute_cart_pricing()`:

1. **Active & Window:** `coupons.active = true`, `starts_at <= now()`, and `expires_at IS NULL OR expires_at > now()`.
2. **Global Usage Limit:** `usage_limit IS NULL OR usage_count < usage_limit`.
3. **Per-Customer Limit:** When customer email is known, `COUNT(*) FROM coupon_redemptions WHERE coupon_id = ... AND email = ... AND status IN ('reserved', 'applied') < per_customer_limit`.
4. **Scope Semantics (`applies_to_product_ids`, `applies_to_category_ids`):**
   - **Both empty:** Store-wide — all cart lines are eligible.
   - **Only `applies_to_product_ids` non-empty:** Line is eligible iff `product_id = ANY(applies_to_product_ids)`.
   - **Only `applies_to_category_ids` non-empty:** Line is eligible iff `category_id IS NOT NULL AND category_id = ANY(applies_to_category_ids)`.
   - **Both non-empty (Union / OR semantics):** Line is eligible iff `product_id = ANY(applies_to_product_ids) OR (category_id IS NOT NULL AND category_id = ANY(applies_to_category_ids))`.
   - **Zero eligible lines:** Rejected with `COUPON_NOT_APPLICABLE`.
5. **Minimum Order Value:** `minimum_order_paise` is evaluated against **`eligible_subtotal_paise`** (sum of `line_subtotal_paise` for eligible lines only). Rejected with `COUPON_MINIMUM_NOT_MET` if below minimum.

---

## 2. Scoped Discount & Deterministic Item Allocation

- **Discount Calculation:**
  - `percentage`: `(eligible_subtotal_paise::bigint * discount_value) / 10000` (integer floor).
  - `fixed`: `discount_value` paise.
  - Capped by `max_discount_paise` (if non-null) and `eligible_subtotal_paise`.
- **Item-Level Allocation (Hamilton / Largest-Remainder Method):**
  - Eligible lines are assigned `base_disc = floor(discount * line_subtotal / eligible_subtotal)`.
  - Remainder `rem = discount - SUM(base_disc)` is distributed 1 paise at a time to eligible lines ordered by `(discount * line_subtotal) % eligible_subtotal DESC, variant_id ASC`.
  - Guarantee: `SUM(order_items.discount_paise) = orders.discount_paise` and `0 <= order_items.discount_paise <= order_items.line_total_paise`.

---

## 3. Scope Referential Integrity

- Retained `uuid[]` arrays (`applies_to_product_ids`, `applies_to_category_ids`) without adding join tables (YAGNI).
- `saveCouponAction` in `src/app/admin/actions.ts` validates submitted UUIDs and filters against live `public.products` and `public.categories` rows before persisting.
- Archived or deleted products/categories cannot match live published variants at checkout; if all scoped items are unavailable, the coupon fails cleanly with `COUPON_NOT_APPLICABLE`.

---

## 4. Concurrency & Reservation Lifecycle

- `create_order` acquires `FOR UPDATE` on `public.coupons`, increments `usage_count`, and inserts `coupon_redemptions` (`status = 'reserved'`).
- `release_expired_reservations`, `mark_payment_failed`, `cancel_unpaid_order`, and `admin_cancel_order` transition `'reserved' -> 'released'` only, triggering `sync_coupon_usage_on_release()` to decrement `usage_count = GREATEST(0, usage_count - 1)`. Repeated calls are no-ops.

---

## 5. Late Payment Coupon Reacquisition (`mark_payment_captured`)

When a late payment arrives after reservation expiry (`coupon_redemptions.status = 'released'`):

1. **Capacity & Eligibility Intact:** Coupon is locked `FOR UPDATE`, verified (`active`, not expired, `usage_count < usage_limit`, `per_customer_limit` not exceeded, scope still matches order items), `usage_count` is incremented by 1, `coupon_redemptions.status` becomes `'applied'`, and the order is confirmed.
2. **Limit Reached / Expired / Disabled / Scope Changed:**
   - **Never** exceeds `usage_limit` or `per_customer_limit`.
   - **Never** rewrites `orders.total_paise` or `orders.discount_paise` on an already-captured payment.
   - Preserves captured payment (`payments.status = 'paid'`, `orders.payment_status = 'paid'`), keeps `coupon_redemptions.status = 'released'`, does **not** confirm fulfilment or deduct stock, and sets `orders.reconciliation_required = true` with `reconciliation_reason = 'Late payment captured after coupon release: <REASON>'` and an `order_status_history` audit entry.
