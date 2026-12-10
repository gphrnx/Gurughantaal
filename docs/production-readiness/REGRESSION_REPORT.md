# Gurughantaal (Vasudhaiva) — Phase 10 Regression Report

**Last Updated:** 2026-12-09

---

## 1. Regression Verification
- All Phase 1–6 SQL test suites (`admin_operations_test.sql`, `phase1_integrity_test.sql`, `phase2_commerce_test.sql`, `phase3_financial_test.sql`, `phase4_payment_test.sql`, `phase5_refunds_orders_test.sql`, `phase6_security_test.sql`) passed after all Phase 5–9 code and schema changes.
- All 28 multi-connection concurrency tests (`phase2` 8/8, `phase3` 7/7, `phase4` 8/8, `phase5` 5/5) passed with zero deadlocks and zero constraint violations.
- No tests were skipped or weakened.

## 2. Issues Found & Fixed During Phase 5–10 Verification
1. **Refund Reconciliation vs Duplicate Captures:** `mark_payment_captured` sets `reconciliation_reason` starting with `'Unexpected second provider capture: ...'`. `admin_initiate_refund` was updated so excess duplicate captures remain refundable and clearing all excess captures clears the `DUPLICATE_PROVIDER_CAPTURE` reconciliation flag.
2. **Null-safe RPC Destructuring in `reconciliation.ts`:** Fixed `admin.rpc("claim_refund_reconciliation_candidates", ...)` destructuring so mock/empty responses do not throw `TypeError`.
3. **Invoice Route Staff Check:** Updated `/api/orders/[orderNumber]/invoice` to read `profileContext?.isAdmin` matching `getCurrentProfile()`.
4. **`user_deletion_requests` Column Names:** Aligned `202612090002_phase6_security_rls_hardening.sql` with `reviewed_at` / `reviewed_by` columns on `user_deletion_requests`.
