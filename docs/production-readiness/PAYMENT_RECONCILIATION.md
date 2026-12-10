# Gurughantaal (Vasudhaiva) — Payment Reconciliation & Recovery

**Last Updated:** 2026-12-08  
**Modules:** `src/lib/payments/reconciliation.ts`, `src/app/api/internal/reconcile-payments/route.ts`

---

## 1. Reconciliation Cases Covered

1. **Uncertain Provider Order Creation (`outcome_unknown` / stale `initiation_in_progress`):** Queries `orders.all({ receipt })` at Razorpay to recover `provider_order_id`, or flags `reconciliation_required` if absent.
2. **Stale Pending Payments:** Queries `orders.fetchPayments(provider_order_id)` at Razorpay and routes any captured payments through `mark_payment_captured`.
3. **Failed / Unprocessed Webhook Events:** Replays verified `payment_events` (`retry_count < 5`, `next_retry_at <= now()`) through `processRazorpayWebhookEvent`.
4. **Duplicate Captures, Stock Shortages, Coupon Exhaustion, Cancelled Orders, Amount/Currency Mismatches:** Recorded in `payments` (`allocation_status`) and `orders.reconciliation_required = true`, surfaced in `/admin/orders?reconciliation=required` and `/admin/orders/[orderNumber]`.

---

## 2. Multi-Worker Safety & Authorization

- `claim_reconciliation_candidates` uses `FOR UPDATE SKIP LOCKED` to lease bounded batches (`p_limit <= 50`) so concurrent workers never overlap.
- `/api/internal/reconcile-payments` requires `Authorization: Bearer <CRON_SECRET>` verified with `timingSafeEqual` (fail-closed if `CRON_SECRET` is unset).
- Reconciliation never invents payments, alters captured amounts, deletes captured records, reopens explicitly cancelled orders, or confirms fulfilment without allocated stock.
