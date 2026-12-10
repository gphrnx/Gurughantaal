# Gurughantaal (Vasudhaiva) — Backup & Recovery Procedures

**Last Updated:** 2026-12-09  
**Phase:** 11 (Deployment & Operational Readiness)

---

## 1. Backup Requirements (Hosted Supabase — Phase 12)
- Enable automated daily backups and Point-in-Time Recovery (PITR) on the hosted Supabase project before accepting live orders.
- **Note:** Local development verification used isolated Docker PostgreSQL (`vasudhaiva-pg`). Actual hosted backup & restore capability cannot be verified until Phase 12.

## 2. Restore & Outage Recovery Procedures
1. **Database Restore:** Restore Supabase PITR to just before the incident timestamp, then verify schema migration state against `supabase/migrations/`.
2. **Application Rollback:** Redeploy the previous known-good container/Vercel deployment. Avoid rolling back app code behind a newer incompatible schema without checking RPC signatures.
3. **Post-Outage Payment & Refund Reconciliation:**
   - Run `POST /api/internal/reconcile-payments` with `Authorization: Bearer <CRON_SECRET>` repeatedly until `paymentsChecked === 0` and `refundsChecked === 0`.
   - Reconcile any remaining `reconciliation_required` orders in `/admin/orders?reconciliation=required` against the Razorpay Dashboard.
4. **Post-Outage Inventory Reconciliation:**
   - Run `POST /api/cron/release-reservations` to release expired unpaid holds.
   - Verify `stock_reserved` against active `stock_reservations` and adjust physical stock only via `admin_adjust_stock` (`/admin/inventory`).
