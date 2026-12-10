# Gurughantaal (Vasudhaiva) — Fulfilment & Shipments (MVP)

**Last Updated:** 2026-12-09  
**Phase:** 5 (Orders, Refunds, Invoices & Fulfilment)

---

## 1. One-Shipment-Per-Order Model
- Enforced at the database level by `UNIQUE(order_id)` on `public.shipments`.
- Managed atomically via `public.admin_upsert_shipment(p_order_id, p_courier_name, p_tracking_number, p_tracking_url, p_status, p_estimated_from, p_estimated_to)`.

## 2. Guards & Validation
- Requires `is_staff()`.
- Locks `orders` (`FOR UPDATE`) and rejects:
  - `ORDER_CANCELLED`
  - `ORDER_RECONCILIATION_REQUIRED`
  - `ORDER_NOT_PAID`
  - `INVALID_TRACKING_URL` (must be `http://` or `https://` when provided)
- Automatically sets `shipped_at` on first transition to `picked_up`/`in_transit`/`out_for_delivery`/`delivered` and `delivered_at` on `delivered`.
- Customer visibility is exposed through `/api/orders/[orderNumber]`, `/orders/[orderNumber]`, `/account/orders/[orderNumber]`, and `/track-order`.
