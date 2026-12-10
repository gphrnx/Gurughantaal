# Gurughantaal (Vasudhaiva) — Checkout Idempotency

**Last Updated:** 2026-12-08  
**Migration:** `202612080010_checkout_idempotency.sql`

---

## 1. Durable Idempotency Mechanism

`public.checkout_idempotency` stores:
- `idempotency_key` (`text primary key`)
- `actor_type` (`'user' | 'guest'`)
- `actor_key` (`user_id::text` for authenticated users, `guest_session_hash` for guests)
- `request_fingerprint` (SHA-256 of canonical sorted `items`, `coupon_code`, `customer` details, normalized `address`, and `expected_total_paise`)
- `status` (`'in_progress' | 'completed' | 'failed'`)
- `order_id` (`uuid references public.orders(id)`)

---

## 2. Concurrency & Conflict Semantics

Inside `public.create_order`:
1. Inserts `(idempotency_key, actor_type, actor_key, request_fingerprint, 'in_progress') ON CONFLICT DO NOTHING`.
2. Acquires `SELECT ... FOR UPDATE` on the `checkout_idempotency` row, serializing concurrent identical submissions.
3. **Actor Isolation:** If `actor_type` or `actor_key` differs, raises `IDEMPOTENCY_ACTOR_MISMATCH` (`403`). A guest or another user can never retrieve someone else's order or rotate their `guest_access_token_hash`.
4. **Payload Conflict:** If `request_fingerprint` differs, raises `IDEMPOTENCY_CONFLICT` (`409`).
5. **Safe Replay:** If `status = 'completed'`, returns the persisted order snapshot (`reused = true`) without recalculating totals or re-reserving stock.
6. **Quote-Drift Protection:** If `QUOTE_CHANGED` or `INSUFFICIENT_STOCK` occurs, the transaction rolls back cleanly so the customer can review the refreshed quote and submit with a rotated key.

---

## 3. Guest Session Binding

- `/api/checkout` binds guest checkouts to `vg_guest_session` (`HttpOnly; SameSite=Lax`) or `guestSessionId`, hashing it with SHA-256 (`orders.guest_session_hash`).
- On `reused = true`, `orders.guest_access_token_hash` is only refreshed after verifying `user_id` or `guest_session_hash` ownership.
