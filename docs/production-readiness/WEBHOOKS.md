# Gurughantaal (Vasudhaiva) — Durable Webhook Processing

**Last Updated:** 2026-12-08  
**Endpoints & Modules:** `src/app/api/payments/razorpay/webhook/route.ts`, `src/lib/payments/webhook-processor.ts`

---

## 1. Security & Validation

- Raw request body is verified via HMAC-SHA256 (`verifyWebhookSignature`) using `RAZORPAY_WEBHOOK_SECRET` and `timingSafeEqual`.
- Payloads larger than 512 KB are rejected (`413`).
- Webhook secrets are never logged; stored `payment_events.payload` is minimized to essential identifiers and amounts.

---

## 2. Durable Claiming & Retry Semantics

`claim_webhook_event` and `complete_webhook_event` enforce:
1. **Atomic Claim:** Inserts `(provider, event_id)` with `processing_status = 'processing'` or reclaims `'received'` / `'failed'` rows under `FOR UPDATE`, incrementing `retry_count`.
2. **No Premature Acknowledgement:** Events are only marked `'processed'` (or `'ignored'`) **after** the corresponding transactional RPC (`mark_payment_captured`, `mark_payment_failed`, `process_refund_webhook`, `record_payment_authorized`) commits.
3. **Recoverable Failures:** If processing fails (including `PAYMENT_NOT_FOUND` due to an initiation race), `complete_webhook_event` records `'failed'` with exponential `next_retry_at` and returns HTTP `500` so Razorpay retries delivery and the reconciliation worker can also recover it.

---

## 3. Out-of-Order & Duplicate Event Handling

- `payment.authorized` updates `authorized_at` without marking the order paid.
- `payment.failed` checks both `orders.payment_status` and all `payments` rows for the order; if any capture exists, it returns `already_paid = true` without cancelling the order or releasing stock.
- `payment.captured` / `order.paid` deduplicate on `provider_payment_id` at the ledger level, independent of `event_id`.
