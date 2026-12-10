# Gurughantaal (Vasudhaiva) — Order Lifecycle & State Transitions

**Last Updated:** 2026-12-09  
**Phase:** 5 (Orders, Refunds, Invoices & Fulfilment)

---

## 1. Valid State Transitions

- **Payment Status (`payment_status`):**
  - `pending` → `paid` (via `mark_payment_captured`)
  - `pending` → `failed` (via `mark_payment_failed`, `cancel_unpaid_order`, `admin_cancel_order`, `release_expired_reservations`)
  - `paid` → `partially_refunded` → `refunded` (via `admin_finalize_refund` or `process_refund_webhook` on primary capture)
- **Fulfilment Status (`fulfilment_status`):**
  - `pending_confirmation` → `confirmed` (on `mark_payment_captured` when stock + coupon succeed) or `cancelled` (unpaid cancellation)
  - `confirmed` → `processing` → `packed` → `shipped` → `delivered` → `returned`
  - **Blocked transitions enforced by `admin_update_fulfilment`:**
    - Cannot reopen `cancelled` orders.
    - Cannot advance `pending`/`failed` payment orders into fulfilment (`ORDER_NOT_PAID`).
    - Cannot advance `reconciliation_required = true` orders into fulfilment (`ORDER_RECONCILIATION_REQUIRED`).
    - Cannot regress `delivered` back to earlier stages or `returned` back to active stages (`INVALID_FULFILMENT_TRANSITION`).

## 2. Cancellation & Inventory Independence
- **Unpaid cancellation** (`cancel_unpaid_order` / `admin_cancel_order`) is idempotent and releases active `stock_reservations` and `coupon_redemptions` exactly once.
- **Paid orders** cannot be cancelled via `admin_cancel_order` (`ORDER_ALREADY_PAID`); they must go through the refund workflow.
- **Refunds do not automatically restock inventory.** Restocking is an explicit inventory movement (`admin_adjust_stock`) when returned goods are physically inspected.
