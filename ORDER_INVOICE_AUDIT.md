# Phase F6 — Order Management, Tracking and Invoice Audit & Fix

**Date:** 2026-12-10  
**Target Environment:** `http://localhost:3001` (connected to Supabase `wsxlrjqxtbrvhzwothlr`)  
**Scope:** Customer Order Management, Admin Order Management, Backend & Security, Receipt/Invoice PDF Generation, Database Regression, and Live Desktop/Mobile Verification.

---

## 1. Root Causes & Defects Identified

1. **Missing `create_order()` Idempotency Column Alignment (`request_hash` vs `request_fingerprint`):**
   - [202612100002_checkout_billing_address.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612100002_checkout_billing_address.sql) referenced `request_hash` and omitted `actor_type` when inserting into `public.checkout_idempotency`, whereas the live table schema uses `(idempotency_key, actor_type, actor_key, request_fingerprint, status)`.
2. **Missing Billing Address Snapshot Display & PDF Support:**
   - [src/lib/commerce/orders.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/orders.ts), [src/app/api/orders/[orderNumber]/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/route.ts), [src/components/orders/order-view.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/components/orders/order-view.tsx), [src/app/admin/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/[orderNumber]/page.tsx), and [src/lib/commerce/invoices.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/invoices.ts) did not select or render `orders.billing_address`.
3. **Missing Customer Order Cancellation & Cancellation Request Flow:**
   - Customers had no self-serve UI or API to cancel unpaid orders (releasing stock reservations and coupon redemptions) or request cancellation on paid pre-dispatch orders, and admins had no queue/resolution flow for customer cancellation requests.
4. **Order Status Timeline & Internal Note Privacy:**
   - `OrderView` declared `history` in its type but never rendered `order.history`, and a newly created order had no `"Order placed"` entry because `orders_status_history` fires `AFTER UPDATE`.
   - `GET /api/orders/[orderNumber]` exposed internal `order_status_history.note` values directly to customers.
5. **Authenticated User Access on `/orders/[orderNumber]`:**
   - [src/app/(store)/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/(store)/orders/[orderNumber]/page.tsx) did not pass `authenticated={Boolean(profileContext?.user)}` to `OrderView`, blocking signed-in users who opened `/orders/[orderNumber]` without a query/localStorage token.
6. **Admin Order Listing, Transitions, Shipment Dates & Audit History:**
   - [src/app/admin/orders/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/page.tsx) capped results at `100` rows with in-memory search and lacked pagination, fulfilment status filter, and cancellation request filter.
   - `admin_update_fulfilment` allowed reverse transitions from `packed`, `processing`, and `confirmed`, and `admin_cancel_order` blocked cancelling fully `refunded` orders.
   - Admin Order Detail did not expose `estimated_delivery_from` / `estimated_delivery_to` inputs, inline receipt viewing (`?inline=1`), or `audit_logs` activity history (and `audit_logs` has table-level `SELECT` revoked from `authenticated`).

---

## 2. Implemented Fixes & Enhancements

- **Database ([202612100003_phase_f6_orders_cancellations_invoices.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612100003_phase_f6_orders_cancellations_invoices.sql), [202612100004_fix_create_order_idempotency_billing.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612100004_fix_create_order_idempotency_billing.sql)):**
  - Fixed `public.create_order()` to use `(idempotency_key, actor_type, actor_key, request_fingerprint, status)` while preserving `p_billing_address` and Phase F4 shipping checks.
  - Added `cancellation_requested_at`, `cancellation_reason`, `cancellation_request_status`, `cancellation_reviewed_at`, `cancellation_reviewed_by`, and partial index `orders_cancellation_requested_idx`.
  - Added `request_order_cancellation()` (`service_role` only: immediate stock-releasing cancellation for unpaid orders; cancellation request for paid pre-dispatch orders; blocks post-dispatch) and `admin_resolve_cancellation_request()`.
  - Updated `cancel_unpaid_order()` to be idempotent, log `inventory_movements`, and record cancellation reason in `order_status_history`.
  - Updated `admin_cancel_order()` to allow closing fully `refunded` orders while keeping `paid` and `partially_refunded` blocked.
  - Tightened `admin_update_fulfilment()` to block reverse transitions from `confirmed`, `processing`, `packed`, `shipped`, `delivered`, and `returned`.
- **Customer API & UI ([src/lib/commerce/orders.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/orders.ts), [src/app/api/orders/[orderNumber]/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/route.ts), [src/app/api/orders/[orderNumber]/cancel/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/cancel/route.ts), [src/app/api/orders/[orderNumber]/invoice/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/invoice/route.ts), [src/lib/commerce/invoices.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/invoices.ts), [src/components/orders/order-view.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/components/orders/order-view.tsx), [src/components/orders/track-order-form.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/components/orders/track-order-form.tsx), [src/app/(store)/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/(store)/orders/[orderNumber]/page.tsx), [src/app/(store)/account/orders/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/(store)/account/orders/page.tsx)):**
  - Added `POST /api/orders/[orderNumber]/cancel` with same-origin, rate-limit, and `getOrderForAccess` enforcement.
  - Added billing address, receipt number, inline PDF viewing (`?inline=1`), PDF download, cancellation UI, cancellation status banners, MRP strikethroughs, shipment delivery estimates, and chronological order timeline to `OrderView`.
  - Stripped internal admin `note` from customer `GET /api/orders/[orderNumber]` history responses.
  - Added visual progress timeline and delivery window dates to `TrackOrderForm`.
  - Kept statutory GSTIN tax invoice issuance blocked when `store_settings.gstin` is null (receipt PDF continues to issue as an Order Summary & Payment Receipt with statutory GSTIN notice).
- **Admin UI & Actions ([src/app/admin/orders/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/page.tsx), [src/app/admin/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/[orderNumber]/page.tsx), [src/app/admin/actions.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/actions.ts)):**
  - Added server-side search, fulfilment filter, cancellation request filter, and 25-per-page pagination on `/admin/orders`.
  - Added billing address display, inline receipt view + PDF download + issued receipt number, cancellation request approval/rejection card (`resolveCancellationRequestAction`), valid-transition option guarding, shipment estimated delivery date inputs, and `audit_logs` activity history (queried server-side via `createAdminClient()` after `context?.isAdmin` verification).

---

## 3. Feature Status Matrix

### Customer Order Management
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Order confirmation page | **PASS** | `/orders/[orderNumber]` verified with token & auth session |
| Order history and order details | **PASS** | `/account/orders` & `/account/orders/[orderNumber]` |
| Order status timeline | **PASS** | 4-step progress bar + chronological `Timeline` events |
| Guest order tracking with secure verification | **PASS** | `/track-order` verifies `orderNumber` + `email` with rate limiting |
| Order cancellation requests | **PASS** | Unpaid immediate cancel + paid pre-dispatch request via `/api/orders/[orderNumber]/cancel` |
| Invoice viewing and PDF download | **PARTIAL** | Receipt viewing (`?inline=1`) & PDF download **PASS**; statutory GST tax invoice **BLOCKED** (merchant `gstin` is null) |

### Admin Order Management
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Order listing, search, filters and pagination | **PASS** | Server-side search, payment/fulfilment/cancellation/reconciliation filters, 25/page |
| Order details and customer information | **PASS** | Items, totals, customer contact, delivery & billing address snapshots |
| Payment and fulfilment status | **PASS** | Payment & refund ledger + fulfilment status badges |
| Order status updates with valid state transitions | **PASS** | Forward-only transitions enforced in `admin_update_fulfilment` & UI |
| Cancellation management | **PASS** | Unpaid/refunded cancel + customer cancellation request review |
| Shipment and tracking number management | **PASS** | Courier, tracking #, URL, status, and estimated delivery dates via `admin_upsert_shipment` |
| Invoice generation and download | **PARTIAL** | Order summary/payment receipt generation & inline/PDF download **PASS**; statutory GST tax invoice **BLOCKED** (`gstin` null) |
| Order activity and audit history | **PASS** | `order_status_history` + `audit_logs` displayed on `/admin/orders/[orderNumber]` |

### Backend & Security
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Order lifecycle and immutable pricing snapshots | **PASS** | Verified in `create_order` & `order_items` |
| Billing and shipping address snapshots | **PASS** | Stored on `orders.billing_address` & `order_addresses` |
| Unauthorized access prevention (orders & invoices) | **PASS** | `getOrderForAccess` returns `404`; unpaid invoice returns `409` |
| Cancellation and inventory release logic | **PASS** | Releases `stock_reservations`, `coupon_redemptions`, logs `inventory_movements` |
| Duplicate orders & invalid status transitions | **PASS** | Idempotency key + fingerprint + `admin_update_fulfilment` guards |
| Invoice numbering, discounts, GST & total consistency | **PASS** | `issue_order_invoice` sequence + `orders_total_consistent` constraint |

---

## 4. Verification & Test Results

- **ESLint (`npm run lint`):** **PASS** (0 errors, 0 warnings).
- **TypeScript (`npm run typecheck`):** **PASS** (0 errors).
- **Vitest (`npm test -- --run`):** **PASS** (14 test files, 96/96 tests passed, including 5 new Phase F6 tests in [phase-f6-orders.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f6-orders.test.ts)).
- **Production Build (`npm run build`):** **PASS** (54/54 routes built, including `/api/orders/[orderNumber]/cancel`).
- **Database Regression (`wsxlrjqxtbrvhzwothlr`, rolled-back transaction):** **PASS** (`create_order`, `request_order_cancellation`, `admin_resolve_cancellation_request`, `admin_update_fulfilment` transition guards, `issue_order_invoice` idempotency).
- **Live Playwright (`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test --workers=1`):** **61 passed, 11 skipped** (including [e2e/phase-f6-orders.spec.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/e2e/phase-f6-orders.spec.ts) on Desktop Chrome & Mobile Pixel 7).
- **Database Isolation Check (`wsxlrjqxtbrvhzwothlr`):** `13` development products preserved, `4` active sample shipping zones preserved, `0` orders, `0` stock reservations, `store_settings.gstin` = `null`.

### Remaining Blockers
1. **Statutory GST Tax Invoice Issuance (`BLOCKED`):** `store_settings.gstin` is `null` (merchant GST registration incomplete); statutory tax invoices remain intentionally blocked while payment receipts (`GG-YYYY-NNNNNN`) work cleanly.
2. **Live Payment Capture & Transactional Email (`BLOCKED` in dev):** Razorpay and Resend remain unconfigured by design in this environment.

### Captured Screenshots (`scratch/`)
- `f6-track-order-desktop.png`
- `f6-track-order-mobile.png`
- `f6-order-detail-desktop.png`
- `f6-order-detail-mobile.png`
- `f6-admin-orders-desktop.png`
- `f6-admin-order-detail-desktop.png`
