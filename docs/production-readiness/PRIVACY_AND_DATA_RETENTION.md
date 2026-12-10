# Gurughantaal (Vasudhaiva) — Privacy & Data Retention

**Last Updated:** 2026-12-09  
**Phase:** 6 (Authentication, Authorization & Security)

---

## 1. Account Deletion Request Lifecycle
1. Authenticated customers submit a deletion request via `requestAccountDeletionAction` (`user_deletion_requests`, forced `status = 'requested'`, `reviewed_at/by/admin_notes = null` via RLS).
2. Customers cannot `UPDATE` or `DELETE` `user_deletion_requests` directly (`REVOKE UPDATE, DELETE ... FROM authenticated`).
3. Administrators process requests via `public.admin_process_deletion_request(p_request_id, p_status, p_admin_notes, p_anonymize)` (`SECURITY DEFINER`, `is_admin()`).
4. When `p_status = 'completed'` and `p_anonymize = true`:
   - `profiles` PII (`full_name`, `email`, `phone`) is overwritten with an anonymized placeholder (`deleted-<id>@anonymized.local`).
   - Saved `addresses`, `wishlists`, and `carts` are deleted.
   - `orders`, `order_items`, `payments`, `refunds`, `invoices`, and `audit_logs` are **preserved** for accounting, tax, and chargeback/refund integrity.

## 2. Unresolved Legal Retention Decisions (Phase 12)
- Exact statutory retention duration for Indian GST / Income Tax / Companies Act order & invoice records must be confirmed by the business owner and tax advisor prior to launch.
- Auth session revocation / `auth.users` hard deletion in hosted Supabase requires the Supabase Auth Admin API in Phase 12 once hosted credentials are configured.
