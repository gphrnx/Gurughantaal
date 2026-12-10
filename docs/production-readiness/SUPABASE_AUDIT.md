# Gurughantaal (Vasudhaiva) — Hosted Supabase Database Audit & Setup Report

**Date:** 2026-12-10  
**Scope:** Phase 2 — Supabase Database Audit and Setup (hosted project `wsxlrjqxtbrvhzwothlr`)

---

## 1. Supabase MCP Connection Status
- **Status:** Connected and operational (`supabase_mcp` `get_project`, `list_tables`, `list_extensions`, `list_migrations`, `execute_sql`, `apply_migration`, `get_advisors`, `generate_typescript_types`).

## 2. Verified Project Identity
- **Project Name:** `Gurughantaal`
- **Project Reference:** `wsxlrjqxtbrvhzwothlr`
- **Project URL:** `https://wsxlrjqxtbrvhzwothlr.supabase.co`
- **Status:** `ACTIVE_HEALTHY`
- **Region:** `ap-south-1`
- **Database Version:** PostgreSQL `17` (`17.12.0.002`, release channel `ga`)
- **Created At:** `2026-12-10T06:41:44.969505Z`

## 3. Database Condition Before Setup
- **Schemas:** `auth`, `extensions`, `graphql`, `graphql_public`, `public`, `realtime`, `storage`, `vault`
- **Tables in `public`:** `0`
- **Applied Migrations:** `0` (`[]`)
- **`auth.users` count:** `0`
- **Custom Functions in `public`:** `0` (only Supabase default `public.rls_auto_enable()`)
- **Storage Buckets:** `0` (`storage.buckets` had 0 rows; `storage.objects` had 0 user-defined policies)
- **Pre-setup Extensions:** `pg_stat_statements` (`1.11`), `pgcrypto` (`1.3`), `plpgsql` (`1.0`), `supabase_vault` (`0.3.2`), `uuid-ossp` (`1.1`)
- **Conclusion:** Verified as a new, empty database dedicated to Gurughantaal with no existing business data or conflicting schema objects.

## 4. Local vs. Hosted Migration Comparison
- **Local Repository (`supabase/migrations/`):** **17** migration files (`202612040001_initial_schema.sql` through `202612090002_phase6_security_rls_hardening.sql`).
- **Hosted Project Before Setup:** **0** migrations applied.
- **Seed Data (`supabase/seed/seed.sql`):** Not executed automatically, in accordance with safety rules (no test products published or prices/inventory fabricated).

## 5. Migrations Applied and Pending
All **17** repository migrations were applied sequentially via `supabase_mcp` `apply_migration`. **0** migrations remain pending.

| # | Local Migration File | Hosted Version | Status |
| --- | --- | --- | --- |
| 1 | `202612040001_initial_schema.sql` | `20261210075733` | Applied |
| 2 | `202612040002_commerce_functions.sql` | `20261210075823` | Applied |
| 3 | `202612050001_admin_operations.sql` | `20261210075854` | Applied |
| 4 | `202612080001_grants_and_rls_functions.sql` | `20261210075914` | Applied |
| 5 | `202612080002_missing_indexes.sql` | `20261210075921` | Applied |
| 6 | `202612080003_integrity_and_constraints.sql` | `20261210075936` | Applied |
| 7 | `202612080004_commerce_lock_order_hardening.sql` | `20261210080003` | Applied |
| 8 | `202612080005_safe_payment_capture_and_reconciliation.sql` | `20261210080025` | Applied |
| 9 | `202612080006_atomic_inventory_adjustment.sql` | `20261210080034` | Applied |
| 10 | `202612080007_atomic_product_image_and_address_ops.sql` | `20261210080052` | Applied |
| 11 | `202612080008_authoritative_pricing_and_coupon_scope.sql` | `20261210080153` | Applied |
| 12 | `202612080009_late_payment_coupon_reacquisition.sql` | `20261210080254` | Applied |
| 13 | `202612080010_checkout_idempotency.sql` | `20261210080410` | Applied |
| 14 | `202612080011_durable_payment_ledger_and_initiation.sql` | `20261210080431` | Applied |
| 15 | `202612080012_hardened_capture_and_reconciliation.sql` | `20261210080600` | Applied |
| 16 | `202612090001_phase5_refunds_orders_fulfilment_invoices.sql` | `20261210081102` | Applied |
| 17 | `202612090002_phase6_security_rls_hardening.sql` | `20261210081117` | Applied |

## 6. Tables, Functions, Triggers, and Indexes Verified
- **Tables:** **33** tables in `public` (`profiles`, `user_roles`, `addresses`, `user_deletion_requests`, `fragrances`, `categories`, `products`, `product_variants`, `product_images`, `inventory_movements`, `carts`, `cart_items`, `wishlists`, `wishlist_items`, `orders`, `order_items`, `order_addresses`, `stock_reservations`, `payments`, `payment_events`, `refunds`, `shipments`, `invoices`, `order_status_history`, `coupons`, `coupon_redemptions`, `contact_enquiries`, `store_settings` (1 singleton row), `content_pages`, `audit_logs`, `notification_logs`, `rate_limits`, `checkout_idempotency`).
- **Functions & RPCs:** All commerce, payment, refund, invoice, admin, security, and rate-limit RPCs verified in `public` (including `create_order`, `quote_cart`, `_compute_cart_pricing`, `begin_payment_initiation`, `complete_payment_initiation`, `fail_payment_initiation`, `mark_payment_captured`, `mark_payment_failed`, `record_payment_authorized`, `claim_webhook_event`, `complete_webhook_event`, `claim_reconciliation_candidates`, `admin_initiate_refund`, `admin_finalize_refund`, `process_refund_webhook`, `claim_refund_reconciliation_candidates`, `admin_update_fulfilment`, `admin_upsert_shipment`, `issue_order_invoice`, `admin_adjust_stock`, `admin_create_product_with_variant`, `admin_swap_product_image_positions`, `set_default_address`, `admin_process_deletion_request`, `consume_rate_limit`, `has_role`, `is_admin`, `is_staff`).
- **Triggers:** **19** non-internal triggers verified across `public` and `auth` (updated-at triggers, `orders_status_history`, `coupon_redemptions_usage_sync`, and `on_auth_user_created` on `auth.users`).
- **Indexes:** **114** indexes verified in `public`.
- **TypeScript Types:** `generate_typescript_types` succeeded cleanly against the hosted schema; application code continues to use hand-written domain types in `src/lib/types.ts`.

## 7. RLS and Permission Verification
- **RLS Coverage:** **33 / 33** tables in `public` have `rowsecurity = true`.
- **Least-Privilege Grants & Guards:**
  - `checkout_idempotency`, `rate_limits`, `payment_events`, `audit_logs`, `notification_logs`: revoked from `anon` and `authenticated`; accessible only via `service_role` or admin/staff RLS policies.
  - `user_deletion_requests`: `UPDATE` and `DELETE` revoked from `authenticated`; `INSERT` constrained by `deletion_requests_insert` (`status = 'requested'`, `reviewed_at IS NULL`, `reviewed_by IS NULL`, `admin_notes IS NULL`); admin updates routed through `admin_process_deletion_request`.
  - `is_staff()` granted to `anon` for public catalogue/content RLS evaluation; `content_admin_*` split into `INSERT`/`UPDATE`/`DELETE`.

## 8. Storage Configuration Status
Two buckets and three `storage.objects` RLS policies were created by `202612040001_initial_schema.sql`:
- `product-images`: `public = true`, `file_size_limit = 5242880` (5 MB), `allowed_mime_types = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']`
  - Policies: `product_images_public_read` (`SELECT`), `product_images_staff_write` (`ALL`, `public.is_staff()`)
- `private-documents`: `public = false`, `file_size_limit = 10485760` (10 MB), `allowed_mime_types = ['application/pdf']`
  - Policy: `private_documents_staff_all` (`ALL`, `public.is_staff()`)

## 9. Security and Performance Advisor Findings
Ran `get_advisors` (`security` and `performance`) after applying all 17 migrations:
- **Security Advisor (`0` errors):**
  - `INFO`: `rls_enabled_no_policy` on `public.checkout_idempotency` (intentional — `anon`/`authenticated` have all privileges revoked; accessed only by `service_role` / `SECURITY DEFINER` RPCs).
  - `WARN`: `function_search_path_mutable` on `public.set_updated_at` and `public.next_order_number`.
  - `WARN`: `extension_in_public` on `citext` (pre-existing extension placement from `202612040001`).
  - `WARN`: `anon_security_definer_function_executable` (7 functions, including Supabase's built-in `rls_auto_enable()`, trigger helpers, and RLS helpers `is_staff`/`is_admin`/`has_role` — note `handle_new_user`, `log_order_status_change`, `sync_coupon_usage_on_release` had `PUBLIC` revoked, while Supabase's linter still flags `anon` default or `is_staff` grant).
  - `WARN`: `authenticated_security_definer_function_executable` (22 functions — expected for `SECURITY DEFINER` admin/staff/customer RPCs that enforce `is_admin()`, `is_staff()`, or `auth.uid()` internally, plus `rls_auto_enable()`).
- **Performance Advisor (`0` errors):**
  - `INFO`: `unindexed_foreign_keys` (15 low-traffic/audit FK columns such as `*_created_by_fkey`, `*_updated_by_fkey`, `orders_coupon_id_fkey`, `cart_items_variant_id_fkey`).
  - `INFO`: `unused_index` (48 indexes — expected on a freshly migrated, zero-traffic database).
  - `WARN`: `auth_rls_initplan` (19 policies calling `auth.uid()` directly rather than `(select auth.uid())`).
  - `WARN`: `multiple_permissive_policies` (65 findings from separate `own_read` + `staff_write`/`admin_write` policies on the same table/action).

## 10. Remaining Database Issues
- **Non-blocking hardening candidates (deferred, since previously applied migrations must not be modified):**
  1. Set explicit `search_path` on `set_updated_at()` and `next_order_number()` in a future incremental migration if desired.
  2. Wrap `auth.uid()` in `(select auth.uid())` in RLS policies and scope `*_staff_write` / `*_admin_write` policies to `INSERT`/`UPDATE`/`DELETE` (or `TO authenticated`) to eliminate `auth_rls_initplan` and `multiple_permissive_policies` warnings at scale.
  3. Add covering indexes on high-frequency FKs (`cart_items(variant_id)`, `orders(coupon_id)`) if query volume warrants.
  4. Catalogue data (`supabase/seed/seed.sql` or admin-created products) and initial admin user bootstrap (`user_roles` `admin` assignment) remain deferred to owner setup.

## 11. Required Environment Variable Names (No Secret Values)
- **Supabase:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET`, `SUPABASE_SERVICE_ROLE_KEY`
- **Application:** `NEXT_PUBLIC_APP_URL`
- **Security & Scheduled Operations (Production):** `CRON_SECRET`, `CONTACT_RATE_LIMIT_SECRET`
- **Optional Integrations (Deferred):** `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `BUSINESS_NOTIFICATION_EMAIL`

## 12. Final Status
**PASS** — All 17 repository migrations applied cleanly to `Gurughantaal` (`wsxlrjqxtbrvhzwothlr`), 33/33 tables have RLS enabled, storage buckets and policies are configured, and zero blocking security or schema errors remain.
