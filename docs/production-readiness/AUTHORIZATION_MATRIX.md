# Gurughantaal (Vasudhaiva) — Authorization Matrix

**Last Updated:** 2026-12-09  
**Phase:** 6 (Authentication, Authorization & Security)

---

| Resource / Action | Anonymous | Customer (Own) | Customer (Other) | Staff | Admin (`admin`) | Service Role |
| --- | --- | --- | --- | --- | --- | --- |
| Published catalogue (`products`, `variants`, `fragrances`, `categories`) | Read | Read | Read | Read / Write | Read / Write | Full |
| `store_settings`, `audit_logs`, `payment_events` | Denied | Denied | Denied | Read (limited) | Read / Write | Full |
| `orders` / `order_items` / `order_addresses` / `shipments` | Guest token only | Read own | Denied | Read / Fulfilment | Read / Fulfilment / Cancel | Full |
| `GET /api/orders/[orderNumber]/invoice` | Guest token only | Read own (paid) | Denied | Read (paid) | Read (paid) | Full |
| `admin_initiate_refund` / `admin_finalize_refund` | Denied | Denied | Denied | Denied | Execute | `admin_finalize_refund` only |
| `process_refund_webhook` / `mark_payment_captured` / `claim_*` | Denied | Denied | Denied | Denied | Denied | Execute |
| `user_deletion_requests` | Denied | `INSERT` (`status='requested'`) / `SELECT` own | Denied | Denied | `admin_process_deletion_request` | Full |
| `addresses` / `wishlists` / `carts` | Denied | Full own | Denied | Read addresses | Read addresses | Full |
