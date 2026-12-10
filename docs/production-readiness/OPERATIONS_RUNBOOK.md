# Gurughantaal (Vasudhaiva) — Operations Runbook

**Last Updated:** 2026-12-09  
**Phase:** 11 (Deployment & Operational Readiness)

---

## 1. Scheduled Operations (Phase 11D)
Configure an external scheduler (e.g., Vercel Cron, GitHub Actions, or Cloud Scheduler) in Phase 12 with `Authorization: Bearer <CRON_SECRET>`:

| Job | Endpoint | Recommended Frequency | Purpose |
| --- | --- | --- | --- |
| Reservation Expiry | `POST /api/cron/release-reservations` | Every 5 minutes | Releases expired `active` stock reservations and `reserved` coupon redemptions (`FOR UPDATE SKIP LOCKED`). |
| Payment & Refund Reconciliation | `POST /api/internal/reconcile-payments` | Every 5–10 minutes | Recovers `outcome_unknown` / stale payment initiations, uncaptured/missed webhooks, and `outcome_unknown` / `provider_pending` refunds in bounded batches (`limit <= 50`). |

Both endpoints fail closed (`401`) if `CRON_SECRET` is unset or invalid (`timingSafeEqual`).

## 2. Health & Diagnostics (Phase 11F)
- `GET /api/health` returns non-sensitive configuration status (`app`, `database`, `payments`, `email`, `timestamp`) with `Cache-Control: no-store`.
- Structured server logs (`console.error` / `console.warn`) include correlation identifiers (`orderNumber`, `paymentId`, `refundId`, `eventId`) and never log secrets or full PII.

## 3. Operator Triage Procedures
- **Reconciliation-Required Orders (`/admin/orders?reconciliation=required`):**
  - **Duplicate Capture (`Unexpected second provider capture`):** Open order detail, select the `excess_duplicate` payment in the refund panel, and refund it. Once all excess captures are refunded, the order's reconciliation flag clears automatically.
  - **Stock Shortage / Coupon Exhausted / Cancelled Order Capture:** Contact the customer and issue a full refund against the captured payment.
- **Uncertain Refunds (`outcome_unknown`):** Do not submit a duplicate refund. Wait for `/api/internal/reconcile-payments` or click retry with the same idempotency key to query Razorpay `fetchMultipleRefund` by `receipt`.
