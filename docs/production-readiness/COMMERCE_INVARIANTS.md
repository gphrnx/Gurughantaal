# Gurughantaal (Vasudhaiva) — Commerce & Inventory Invariants

**Last Updated:** 2026-12-08  
**Phase:** 2 (Transactional Commerce, Inventory Integrity & Concurrency Hardening)

---

## 1. Inventory Semantics

- `product_variants.stock_available` (`integer >= 0`): Total physical on-hand inventory in the warehouse. It is **not** decremented on order creation/reservation; it is decremented only when a payment is captured (`mark_payment_captured`) or adjusted by staff (`admin_adjust_stock`).
- `product_variants.stock_reserved` (`integer >= 0`): Total units currently held by `active` `stock_reservations` for unpaid pending orders.
- **Sellable Inventory:** `stock_available - stock_reserved`. Checkout (`create_order`) and late-capture reallocation (`mark_payment_captured`) only allocate from sellable inventory.
- `stock_reservations.quantity` (`integer > 0`): Units reserved for `(order_id, variant_id)`.
- `inventory_movements.stock_before` (`integer >= 0`, nullable for legacy pre-Phase-2 rows): `stock_available` immediately before the mutation.
- `inventory_movements.stock_after` (`integer >= 0`): `stock_available` immediately after the mutation.

---

## 2. Enforceable Invariants

1. **Non-negative & Bounded Stock:** `stock_available >= 0`, `stock_reserved >= 0`, and `stock_reserved <= stock_available` (enforced by `variants_stock_nonnegative` and `variants_reserved_within_stock`).
2. **Reservation Conservation:** For any variant `v`, `v.stock_reserved = COALESCE(SUM(sr.quantity), 0)` over `stock_reservations sr WHERE sr.variant_id = v.id AND sr.status = 'active'`.
3. **Movement Conservation:** Every change to `product_variants.stock_available` (via `mark_payment_captured` or `admin_adjust_stock`) emits an `inventory_movements` row in the same transaction with `stock_after = stock_before + delta`.
4. **Atomic Reservation Release & Expiry:** Releasing or expiring an `active` reservation decrements `stock_reserved` by `quantity` and transitions the reservation to `'released'` or `'expired'` in the same transaction. Repeated calls are no-ops.
5. **Admin Adjustment Floor:** `admin_adjust_stock` rejects any delta that would cause `stock_available + delta < 0` (`NEGATIVE_STOCK`) or `stock_available + delta < stock_reserved` (`STOCK_BELOW_RESERVED`).

---

## 3. Payment Capture & Reconciliation Scenarios (`mark_payment_captured`)

| Scenario | Condition | Behaviour |
| --- | --- | --- |
| **A — Active reservation** | Order not explicitly cancelled; `active` reservations exist | Consumes `active` reservations, decrements `stock_available` & `stock_reserved`, inserts `inventory_movements`, applies `coupon_redemptions`, confirms order (`fulfilment_status = 'confirmed'`). |
| **B — Expired reservation, sufficient stock** | No `active` reservations; not explicitly cancelled; all items have `stock_available - stock_reserved >= qty` | Checks coupon reacquisition first if `coupon_redemptions.status = 'released'` (active, not expired, global/per-customer limits, scope match). If valid, reacquires coupon (`usage_count + 1`, `'applied'`), deducts `stock_available`, inserts `inventory_movements`, marks expired reservations `'consumed'`, confirms order. If coupon cannot be reacquired, preserves captured payment & original snapshot, does **not** deduct stock or confirm fulfilment, and sets `reconciliation_required = true`. |
| **C — Expired reservation, insufficient stock** | No `active` reservations; not explicitly cancelled; at least one item lacks sellable stock | Preserves captured payment (`payments.status = 'paid'`, `orders.payment_status = 'paid'`), does **not** confirm fulfilment, does **not** deduct stock, sets `orders.reconciliation_required = true` and `reconciliation_reason`. |
| **D — Explicitly cancelled order** | `orders.fulfilment_status = 'cancelled'` with `cancellation_source IN ('admin', 'customer', 'payment_failed')` (or failed without expired reservations) | Does **not** reopen order or allocate stock; preserves captured payment; sets `orders.reconciliation_required = true`. |
| **E — Duplicate capture event** | `payments.status` already paid and same `provider_payment_id` | Idempotent return (`already_processed = true`); zero stock/coupon/movement side effects. |
| **F — Unexpected second provider capture** | `payments.status` already paid with a **different** `provider_payment_id` | Preserves secondary capture metadata in `payments.raw_summary.unexpected_captures`, sets `orders.reconciliation_required = true`, appends `order_status_history`; zero duplicate stock allocation. |
