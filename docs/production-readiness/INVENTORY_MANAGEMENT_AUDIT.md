# Phase F8 — Inventory Management: Audit, Implementation & Verification

**Date:** 2026-12-12  
**Target Environment:** `http://localhost:3001` (connected to Supabase `wsxlrjqxtbrvhzwothlr`)  
**Scope:** Inventory Architecture & Database (F8A), Stock Reservation & Order Lifecycle (F8B), Admin Inventory Dashboard (F8C), Stock Management (F8D), Low-Stock Alerts (F8E), Storefront Integration (F8F), Inventory Reports (F8G), Security & Data Integrity (F8H), and Testing & Regression (F8I).

---

## 1. Existing Architecture & Defects Discovered

1. **Mutable `inventory_movements` RLS Policy:**
   - `public.inventory_movements` had an `inventory_staff_all` policy (`FOR ALL` for `is_staff()`), allowing staff to `UPDATE` or `DELETE` movement history rows.
2. **Incomplete Movement Logging Across Reservation Lifecycle:**
   - `create_order()`, `mark_payment_failed()`, and `release_expired_reservations()` updated `stock_reserved` without writing `inventory_movements` entries, while `cancel_unpaid_order()` and `admin_cancel_order()` omitted `stock_before`.
3. **Missing Mandatory Reason & Adjustment Types in Admin Stock UI:**
   - [src/app/admin/inventory/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/inventory/page.tsx) and [src/app/admin/actions.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/actions.ts) hardcoded `restock`/`adjustment`, did not require an adjustment reason/note, lacked opening-stock/physical-count correction (`correction`), `damage`, and `return` workflows, lacked threshold/cost configuration, and had no search, category/status filters, pagination, or reports.
4. **Missing Return Inspection & Restocking Flow:**
   - `admin_update_fulfilment()` allowed marking orders as `returned`, but there was no authorized inspection and restocking RPC/UI preventing over-restocking.
5. **Missing Low-Stock / Out-of-Stock Alert Tracking & Duplicate Prevention:**
   - There was no `low_stock_alerts` table or deduplicated Resend email dispatch for low-stock / out-of-stock transitions.
6. **Cart Store Stock Clamping Edge Case:**
   - `useCartStore.addItem()` in [src/store/cart-store.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/store/cart-store.ts) used `existing.maxQuantity` instead of updating to fresh `incoming.maxQuantity` when re-adding an existing variant.
7. **Observed Reservation Drift in Seed/Test Data:**
   - `product_variants` (`DEV-OUD-SCENTED-50G` = `6`, plus `DEV-PAKEEZAH-MASALA-50G` = `1` and `DEV-VANILLA-MASALA-50G` = `1` from earlier E2E direct table cleanups) has `stock_reserved > 0` with `0` active `stock_reservations` rows. Existing stock was **not** silently reset per Phase F8 rules; the admin dashboard surfaces this drift (`Reserved Stock` card).

---

## 2. Database Changes & Files Changed

### Database Migration (`supabase/migrations/202612120002_phase_f8_inventory_management.sql`)
- Added nullable `cost_paise` (`CHECK (cost_paise is null or cost_paise >= 0)`) to `public.product_variants`.
- Added `stock_reserved_before` and `stock_reserved_after` (with non-negative checks) and query indexes (`inventory_movements_created_at_idx`, `inventory_movements_reason_created_idx`, `inventory_movements_created_by_idx`) to `public.inventory_movements`.
- Replaced `inventory_staff_all` with `inventory_movements_staff_select` (`FOR SELECT` only), revoked `INSERT, UPDATE, DELETE` from `anon, authenticated`, and added `inventory_movements_immutable_trg` (`BEFORE UPDATE OR DELETE` raising `INVENTORY_MOVEMENTS_IMMUTABLE`).
- Created `public.low_stock_alerts` with partial unique index `low_stock_alerts_open_variant_idx` (`WHERE status in ('active', 'acknowledged')`) for duplicate alert prevention and staff-only `SELECT` RLS.
- Added/updated `SECURITY DEFINER` RPCs:
  - `sync_variant_low_stock_alert(uuid)` + `inventory_movements_low_stock_sync_trg` (`AFTER INSERT ON inventory_movements`)
  - `admin_adjust_stock()` (requires `p_note` >= 3 chars, locks variant `FOR UPDATE`, prevents negative stock and `stock_after < stock_reserved`, logs `inventory_movements` + `audit_logs`)
  - `admin_set_stock_level()` (opening stock / physical count correction)
  - `admin_update_variant_inventory_settings()` (`low_stock_threshold` & optional `cost_paise`)
  - `admin_restock_returned_item()` (requires `fulfilment_status = 'returned'` and prevents restocking more than ordered quantity)
  - `admin_acknowledge_low_stock_alert()`
  - Updated `create_order()`, `release_expired_reservations()`, `mark_payment_failed()`, `cancel_unpaid_order()`, `admin_cancel_order()` to log `reservation` / `reservation_release` movements with `stock_before`, `stock_after`, `stock_reserved_before`, and `stock_reserved_after`.

### Application Files
- [src/lib/notifications/email.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/notifications/email.ts): Added `low_stock_alert` / `out_of_stock_alert` templates and `renderLowStockAlertEmailHtml()`.
- [src/lib/notifications/inventory-alerts.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/notifications/inventory-alerts.ts): Added `processPendingLowStockAlerts()` with `notification_logs` idempotency and retry/failure tracking.
- [src/app/api/cron/release-reservations/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/cron/release-reservations/route.ts), [src/app/api/payments/razorpay/verify/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/payments/razorpay/verify/route.ts), [src/lib/payments/webhook-processor.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/payments/webhook-processor.ts), [src/lib/payments/reconciliation.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/payments/reconciliation.ts): Wired `processPendingLowStockAlerts()`.
- [src/app/admin/actions.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/actions.ts): Hardened `adjustStockAction` (modes, reasons, mandatory note) and added `updateVariantInventorySettingsAction`, `acknowledgeLowStockAlertAction`, `retryLowStockAlertEmailsAction`, and `restockReturnedItemAction`.
- [src/app/admin/inventory/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/inventory/page.tsx): Built full `/admin/inventory` dashboard (6 KPIs, reservation drift indicator, active alerts panel, search/category/status filters, pagination, desktop & mobile adjustment forms, immutable movement history with actor & date-range filters, and inventory reports).
- [src/app/admin/products/[id]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/products/[id]/page.tsx): Added adjustment reason selector and mandatory note.
- [src/app/admin/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/[orderNumber]/page.tsx): Added **Return Inspection & Restock** panel for `returned` orders.
- [src/store/cart-store.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/store/cart-store.ts): Clamped `addItem` against fresh `incoming.maxQuantity`.
- Tests: [src/lib/__tests__/phase-f8-inventory.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f8-inventory.test.ts), [src/lib/__tests__/phase6-security.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase6-security.test.ts), [e2e/phase-f8-inventory.spec.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/e2e/phase-f8-inventory.spec.ts).

---

## 3. Feature Status Matrix

| Feature | Status | Notes |
| :--- | :--- | :--- |
| F8A — Inventory architecture, constraints & immutable ledger | **PASS** | `cost_paise`, `stock_reserved_before/after`, indexes, `inventory_movements_immutable_trg` |
| F8B — Stock reservation, release & return restocking lifecycle | **PASS** | Cart quote non-reserving; checkout atomic lock; capture/fail/cancel/expiry/return verified |
| F8C — Admin `/admin/inventory` dashboard | **PASS** | KPIs, drift warning, search, category/status filters, pagination, desktop & mobile |
| F8D — Server-validated stock management & audit trail | **PASS** | Add, reduce, correction, damage, return, threshold/cost settings, mandatory reasons, actor tracking |
| F8E — Low-stock & out-of-stock alerts | **PASS** (Email **BLOCKED** in dev) | Deduplicated DB alerts & admin UI **PASS**; live Resend email **BLOCKED** pending `.env.local` keys |
| F8F — Storefront stock display & cart validation | **PASS** | Product cards, variant selection, out-of-stock disablement, cart clamping, checkout revalidation |
| F8G — Inventory reports & cost-only valuation | **PASS** | Date-range, additions/reductions, returns/damage, by-admin breakdown, strict cost-only valuation |
| F8H — Security, RLS & concurrency integrity | **PASS** | Staff-only RPCs, immutable movement history, `FOR UPDATE` locking, no service-role exposure |

---

## 4. Verification & Test Results

- **ESLint (`npm run lint`):** **PASS** (0 errors, 0 warnings).
- **TypeScript (`npm run typecheck`):** **PASS** (0 errors).
- **Vitest (`npm test -- --run`):** **PASS** (16 test files, 107/107 tests passed, including [phase-f8-inventory.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f8-inventory.test.ts)).
- **Production Build (`npm run build`):** **PASS** (55/55 routes built).
- **Rolled-Back Database Regression (`wsxlrjqxtbrvhzwothlr`):** **PASS** (unauthorized `FORBIDDEN`, mandatory reason `ADJUSTMENT_REASON_REQUIRED`, addition/damage/correction, `INVENTORY_MOVEMENTS_IMMUTABLE` on `UPDATE`/`DELETE`, `low_stock_alerts` deduplication, checkout -> capture -> delivered -> returned -> `admin_restock_returned_item` + `RESTOCK_EXCEEDS_RETURNED_QTY`, `mark_payment_failed`, `cancel_unpaid_order`).
- **Live Playwright (`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test e2e/phase-f8-inventory.spec.ts --workers=1`):** **PASS** (6/6 passed across Desktop Chrome & Mobile Pixel 7; 0 horizontal overflow).
- **Database Isolation Check (`wsxlrjqxtbrvhzwothlr`):** `13` development products preserved, `16` variants preserved (`370` physical units), `4` active sample shipping zones preserved, `0` orders.

### Remaining Blockers & Manual Setup
1. **Live Low-Stock Alert Emails (`BLOCKED` in dev):** Requires `RESEND_API_KEY`, `EMAIL_FROM`, and `BUSINESS_NOTIFICATION_EMAIL` in `.env.local`.
2. **Purchase Cost Valuation (`Not configured` by design):** Variants have `cost_paise = NULL` until an administrator enters actual purchase costs per variant.
3. **Pre-existing Reservation Drift (`8` units):** Surfaced in `/admin/inventory` (`Reserved Stock` card) without silently altering existing variant stock.

### Captured Screenshots (`scratch/`)
- `f8-admin-inventory-desktop.png`
- `f8-admin-inventory-mobile.png`
- `f8-admin-inventory-reports-desktop.png`
