# Admin Feature Matrix

| Module / Capability | Implementation Status | Authorization | External Dependencies | Notes / Gaps |
| --- | --- | --- | --- | --- |
| Admin Gate & Layout (`AdminGate`, `AdminNav`) | Implemented | `admin` or `staff` | Supabase | Shows honest config/auth/role messages |
| Dashboard Overview & KPIs | Implemented | `admin` or `staff` | Supabase + `admin_dashboard_metrics` RPC | Revenue, paid/pending orders, low-stock, enquiries, reconciliation count |
| Product Creation & Editing | Implemented | `admin` or `staff` | Supabase | Enforces `productIsPublishable()` (requires >=1 active variant with `price_paise > 0`) |
| Fragrance Management UI | **Not Implemented** | — | — | No `/admin/fragrances` route; relies on `supabase/seed/seed.sql` |
| Category CRUD | Implemented | `admin` or `staff` | Supabase | Create, update, delete |
| Variant & Pricing CRUD | Implemented | `admin` or `staff` | Supabase | Rupee-to-paise parsing, `price <= mrp`, SKU uniqueness |
| Product Image Upload & Reorder | Implemented | `admin` or `staff` | Supabase + `product-images` Storage bucket | Magic-byte sniffing (`sniffImageType`), max 5MB, atomic position swap RPC |
| Inventory & Stock Adjustment | Implemented | `admin` or `staff` | Supabase + `admin_adjust_stock` RPC | Records `inventory_movements` ledger entries |
| Order Listing & Detail | Implemented | `admin` or `staff` | Supabase | Payment history, primary/duplicate capture flags, reconciliation alert |
| Fulfilment & Shipment Tracking | Implemented | `admin` or `staff` | Supabase + `admin_update_fulfilment` / `admin_upsert_shipment` | Works without Razorpay |
| Order Cancellation | Implemented | `admin` or `staff` | Supabase + `admin_cancel_order` RPC | Releases stock reservations |
| Order Invoice Download | Implemented | `admin` or `staff` (or order owner) | Supabase | `/api/orders/[orderNumber]/invoice` |
| Refunds (Partial & Full) | Implemented | `admin` only (`requireAdminClient`) | Supabase + **Razorpay** | Fails safely with `razorpay_not_configured` when Razorpay keys are absent |
| Customer Overview & Role Management | Implemented | Staff (read) / Admin (roles) | Supabase + `admin_customer_overview` RPC | Blocks self-demotion and removing the last admin |
| Account Deletion Requests | Implemented | `admin` only | Supabase + `admin_process_deletion_request` RPC | Preserves accounting records per retention policy |
| Coupons & Scoped Discounts | Implemented | `admin` only | Supabase | IST `datetime-local` parsing, product/category scoping |
| Contact Enquiries Desk | Implemented | `admin` or `staff` | Supabase | Status workflow (`new`, `in_progress`, `resolved`, `closed`, `spam`) + notes |
| Store Settings | Implemented | Staff (read) / Admin (write) | Supabase | **Gap:** `contact_*` / `business_*` DB columns are not read by `/contact` or `StoreFooter` (which read `NEXT_PUBLIC_*` env vars) |
| Editorial Content Pages | Implemented | Staff (read) / Admin (write) | Supabase | Policy pages are served from `src/lib/policies.ts` |
| Audit Logs Viewer | **Not Implemented** | — | — | `log_admin_action` writes to `audit_logs`, but no `/admin/audit-logs` UI exists |
