# Gurughantaal (Vasudhaiva) — Deployment & Database Migration Runbook

**Last Updated:** 2026-12-09  
**Phase:** 11 (Deployment & Operational Readiness)

---

## 1. Deployment Order (Database Before Application)
1. **Always take a verified database backup/snapshot** before applying migrations.
2. **Apply pending SQL migrations** in strict lexical order before rolling out new application code that calls newly added RPCs or columns.
3. **Never modify or reorder** previously applied migrations.
4. **Build and deploy** the Next.js application (`npm ci && npm run build`) with validated environment variables.

## 2. Migration History (17 Files)
1. `202612040001_initial_schema.sql` — Core tables, enums, RLS policies.
2. `202612040002_commerce_functions.sql` — Initial commerce RPCs.
3. `202612050001_admin_operations.sql` — Admin RPCs.
4. `202612080001_grants_and_rls_functions.sql` — Grants & `is_staff` / `content_admin_write` fixes.
5. `202612080002_missing_indexes.sql` — FK and query-path indexes (`SHARE` lock during index creation).
6. `202612080003_integrity_and_constraints.sql` — Staged `NOT VALID` + `VALIDATE` constraints, `UNIQUE(order_id)` on `shipments`.
7. `202612080004_commerce_lock_order_hardening.sql` — Canonical row-locking hierarchy.
8. `202612080005_safe_payment_capture_and_reconciliation.sql` — Late payment capture & reconciliation flags.
9. `202612080006_atomic_inventory_adjustment.sql` — `admin_adjust_stock`.
10. `202612080007_atomic_product_image_and_address_ops.sql` — Atomic image swap & default address.
11. `202612080008_authoritative_pricing_and_coupon_scope.sql` — `_compute_cart_pricing`, coupon scoping, tax-inclusive GST.
12. `202612080009_late_payment_coupon_reacquisition.sql` — Late-payment coupon validation.
13. `202612080010_checkout_idempotency.sql` — `checkout_idempotency`.
14. `202612080011_durable_payment_ledger_and_initiation.sql` — Payment initiation state machine.
15. `202612080012_hardened_capture_and_reconciliation.sql` — Duplicate capture normalization & reconciliation claiming.
16. `202612090001_phase5_refunds_orders_fulfilment_invoices.sql` — Refund reservation (`admin_initiate_refund`/`admin_finalize_refund`), hardened `process_refund_webhook`, `admin_upsert_shipment`, `issue_order_invoice`.
17. `202612090002_phase6_security_rls_hardening.sql` — `user_deletion_requests` grant/RLS hardening & `admin_process_deletion_request`.

## 3. CI/CD & Branch Protection
- `.github/workflows/ci.yml` runs `lint`, `typecheck`, `vitest`, `next build`, Playwright Chromium E2E, and PostgreSQL 17 migration + SQL tests on every push/PR to `main`.
- **Recommended GitHub Branch Protection on `main`:** Require pull request reviews (1+ approval), require `app-checks` and `database-migrations-and-concurrency` status checks to pass, and disable force-pushes.
- **Database Types:** The project intentionally uses hand-written TypeScript domain types in `src/lib/types.ts` verified against SQL migrations.
