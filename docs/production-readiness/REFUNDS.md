# Gurughantaal (Vasudhaiva) — Refund Architecture & Concurrency Safety

**Last Updated:** 2026-12-09  
**Phase:** 5 (Orders, Refunds, Invoices & Fulfilment)

---

## 1. Refund State Machine

`public.refunds` tracks both the financial `status` (`refund_status` enum: `initiated`, `processing`, `processed`, `failed`, `cancelled`) and the granular `operation_state`:

| `operation_state` | `refunds.status` | Capacity Reserved? | Meaning |
| --- | --- | --- | --- |
| `requested` / `reserved` | `initiated` | Yes | Refund validated and capacity reserved. |
| `initiation_in_progress` | `initiated` | Yes | Atomic reservation committed; Razorpay API call in flight. |
| `outcome_unknown` | `initiated` | **Yes** | Timeout, 5xx, or stale claim; capacity stays reserved until reconciled. |
| `provider_pending` | `processing` | Yes | Razorpay accepted refund (`status = pending`). |
| `processed` | `processed` | Yes (settled) | Provider confirmed refund settled. |
| `failed` | `failed` | **No (released)** | Definitive 4xx rejection or provider `status = failed`. |
| `reconciliation_required` | `initiated` / `processing` | **Yes** | Mismatch or unresolved recovery; requires operator/worker check. |

### Valid Transitions
- `admin_initiate_refund` → `initiation_in_progress` (commits **before** calling Razorpay).
- `initiation_in_progress` → `processed` | `provider_pending` | `failed` | `outcome_unknown` | `reconciliation_required` (via `admin_finalize_refund`).
- `outcome_unknown` / `reconciliation_required` → `processed` | `provider_pending` | `failed` (via `fetchRazorpayPaymentRefunds` recovery or `process_refund_webhook`).

---

## 2. Concurrency & Over-Refund Invariant

**Financial Invariant:**
$$\text{SUM}(\text{processed refunds}) + \text{SUM}(\text{initiated/processing commitments}) \le \text{payment.amount\_paise}$$

- `admin_initiate_refund` locks in canonical order: `orders` → `payments` → `refunds` (`FOR UPDATE`), then computes committed refunds and inserts the reservation row before committing.
- No database locks are held during Razorpay HTTP calls.
- Duplicate captures (`is_primary_capture = false`, `allocation_status = 'excess_duplicate'`) are refunded independently against their own `payments.id` without marking the primary order `refunded`.
- When all excess duplicate captures for an order with `reconciliation_reason = 'DUPLICATE_PROVIDER_CAPTURE'` reach `refunded`, `orders.reconciliation_required` is cleared.
