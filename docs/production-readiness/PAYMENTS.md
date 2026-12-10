# Gurughantaal (Vasudhaiva) — Payment Architecture & Ledger

**Last Updated:** 2026-12-08  
**Phase:** 4 (Checkout Idempotency, Razorpay Payment Integrity & Financial Reconciliation)

---

## 1. Domain Model & Cardinalities

| Concept | Authoritative Record | Cardinality | Notes |
| --- | --- | --- | --- |
| **Internal Commerce Order** | `public.orders` | 1 per logical checkout | Holds authoritative `total_paise`, `payment_status`, `fulfilment_status`, and `reconciliation_required`. |
| **Checkout Request** | `public.checkout_idempotency` | 1 per `idempotency_key` | Binds key to `actor_type`, `actor_key`, and canonical `request_fingerprint`. |
| **Payment Initiation / Attempt** | `public.payments` | 1 active pending per `order_id`; N failed/completed | Tracks `initiation_status` (`initiation_required` → `initiation_in_progress` → `provider_order_created` / `initiation_failed` / `outcome_unknown` / `reconciliation_required`). |
| **Razorpay Order** | `payments.provider_order_id` | `UNIQUE` on primary row | Created via `orders.create` using persisted `orders.total_paise` only. |
| **Captured Provider Payment** | `public.payments` | `UNIQUE (provider, provider_payment_id)` | Every distinct `provider_payment_id` has an independent row with `amount_paise`, `currency`, `status`, `captured_at`, `is_primary_capture`, and `allocation_status`. |
| **Unexpected Additional Capture** | `public.payments` | `is_primary_capture = false`, `allocation_status = 'excess_duplicate'` | Linked via `order_id` and `related_provider_order_id`; independently refundable without altering inventory or coupons. |
| **Refund** | `public.refunds` | N per `payments.id` | References `payments.id` directly, supporting refunds on both primary and duplicate captures. |

---

## 2. Razorpay Order Initiation & Retry Lifecycle

Handled by `begin_payment_initiation`, `complete_payment_initiation`, `fail_payment_initiation`, and `initiateOrderPayment()` in `src/lib/payments/initiation.ts`:

1. **Short Transaction Ownership:** `begin_payment_initiation` locks `orders` and `payments` (`FOR UPDATE`), transitions `initiation_status` to `'initiation_in_progress'`, and commits **before** any external HTTP call to Razorpay. No database locks are held during network I/O.
2. **Reuse:** If a `payments` row already has `provider_order_id` and `initiation_status = 'provider_order_created'`, it is reused.
3. **Concurrent Click Protection:** If `initiation_status = 'initiation_in_progress'` within the stale window (30s), concurrent callers receive `409 PAYMENT_INITIATION_IN_PROGRESS`.
4. **Definite Rejection (4xx):** Transitions to `'initiation_failed'`; allows cancelling a brand-new unpaid order or retrying cleanly.
5. **Uncertain Outcome (Timeout / 5xx / Local Persistence Failure):** Transitions to `'outcome_unknown'` (never cancels the order or blindly creates a second Razorpay order). Immediately—and on subsequent retries via `'recover_or_reconcile'`—queries `orders.all({ receipt })` at Razorpay. If not conclusively found, transitions to `'reconciliation_required'`.

---

## 3. Payment Verification (`/api/payments/razorpay/verify`)

1. Verifies customer ownership (`user_id` or `guest_access_token_hash`).
2. Looks up the persisted `payments.provider_order_id` (never trusts an unpersisted browser order ID).
3. Verifies HMAC-SHA256 signature with `timingSafeEqual` against `payment.provider_order_id`.
4. Fetches authoritative payment state from Razorpay (`fetchRazorpayPayment`).
5. Distinguishes:
   - `authorized` (not captured): records `record_payment_authorized`, returns `202 pending_verification` (tells customer not to pay again).
   - `failed`: returns `409 PAYMENT_FAILED`.
   - `captured` with `order_id` mismatch: rejects `409 PROVIDER_ORDER_MISMATCH`.
   - `captured` (including amount/currency mismatches): routes through `mark_payment_captured`, preserving payment evidence and flagging `orders.reconciliation_required = true` when fulfilment cannot be confirmed.
6. Confirmation emails are sent **only** when `confirmed === true` and `reconciliationRequired === false`.

---

## 4. Refund Safety Coordination (Phase 5 Dependency)

- `payments` normalizes every distinct `provider_payment_id` into its own row, making duplicate captures independently refundable in Phase 5.
- `refundOrderAction` includes fail-closed guards blocking refunds when `orders.reconciliation_required = true` or when an `initiated`/`processing` refund already exists for that `payment_id`.
- Complete pre-flight refund reservation (`admin_initiate_refund` / `admin_finalize_refund`) remains scoped for Phase 5.
