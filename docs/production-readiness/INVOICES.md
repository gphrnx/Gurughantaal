# Gurughantaal (Vasudhaiva) — Order Receipts & Invoices

**Last Updated:** 2026-12-09  
**Phase:** 5 (Orders, Refunds, Invoices & Fulfilment)

---

## 1. Concurrency-Safe Numbering
- `public.issue_order_invoice(p_order_id)` locks `orders` (`FOR UPDATE`), requires `payment_status IN ('paid', 'partially_refunded', 'refunded')`, and returns the existing `public.invoices` row if already issued.
- New numbers are generated from `public.invoice_number_seq` (`GG-YYYY-000001`) with `ON CONFLICT (order_id) DO NOTHING`.

## 2. Authorization & Data Integrity
- Endpoint: `GET /api/orders/[orderNumber]/invoice` (`Cache-Control: private, no-store, max-age=0`).
- Access requires authenticated order ownership (`user_id`), a valid guest order token (`?token=...` verified via SHA-256 + `timingSafeEqual`), or staff role (`is_staff()`).
- Totals (`subtotal_paise`, `discount_paise`, `tax_paise`, `shipping_paise`, `total_paise`) and line items are read exclusively from the immutable `orders` / `order_items` snapshot.

## 3. Statutory Disclaimer (Phase 12)
- The generated PDF is accurately titled **Order Summary & Payment Receipt**.
- No GSTIN, HSN codes, legal entity address, or CGST/SGST/IGST split is fabricated; statutory tax invoice details remain deferred to Phase 12 business configuration.
