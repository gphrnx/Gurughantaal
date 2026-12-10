# Gurughantaal (Vasudhaiva) — Phase 12 External Setup Package

**Last Updated:** 2026-12-09  
**Purpose:** Complete owner-facing setup guide for Phase 12 external integrations. Do **not** commit real secrets to git.

---

### 1. Supabase Project Setup
- **Required action:** Create production Supabase project in Asia South (Mumbai, `ap-south-1`).
- **Responsible person:** Business Owner / DevOps.
- **Required configuration:** Project name, strong DB password, region `ap-south-1`.
- **Expected result:** Active Supabase Postgres 15+/17 instance.
- **Verification procedure:** Dashboard shows project status `Healthy`.
- **Failure symptoms:** Connection timeouts or wrong region latency.
- **Blocks launch:** Yes.

### 2. Supabase Environment Variables
- **Required action:** Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET=product-images`.
- **Responsible person:** DevOps.
- **Required configuration:** Server-only `SUPABASE_SERVICE_ROLE_KEY` never prefixed with `NEXT_PUBLIC_`.
- **Expected result:** `GET /api/health` reports `database: "configured"`.
- **Verification procedure:** Curl `/api/health` and verify `database: "configured"`.
- **Failure symptoms:** Storefront stays in preview mode (`503` on checkout/quote).
- **Blocks launch:** Yes.

### 3. Database Migration Application
- **Required action:** Apply all 17 files in `supabase/migrations/` in lexical order.
- **Responsible person:** DevOps / Backend Engineer.
- **Required configuration:** `supabase db push` or `psql -v ON_ERROR_STOP=1` per `DEPLOYMENT.md`.
- **Expected result:** All tables, indexes, constraints, RLS policies, and RPCs created cleanly.
- **Verification procedure:** Verify `public.admin_initiate_refund` and `public.user_deletion_requests` exist.
- **Failure symptoms:** RPC not found errors in app logs.
- **Blocks launch:** Yes.

### 4. Database Type Compatibility
- **Required action:** Verify `src/lib/types.ts` against deployed schema (handwritten types approach).
- **Responsible person:** Engineer.
- **Required configuration:** Optional `supabase gen types typescript` diff check.
- **Expected result:** Zero schema-type mismatches.
- **Verification procedure:** `npm run typecheck`.
- **Failure symptoms:** Runtime missing column errors.
- **Blocks launch:** No (already verified against migrations).

### 5. Authentication Settings
- **Required action:** Configure Supabase Auth Site URL, Redirect URLs (`https://<domain>/auth/callback`), email confirmation, and password policy.
- **Responsible person:** Business Owner / DevOps.
- **Required configuration:** Add production domain + `/auth/callback` to Supabase Auth Redirect URLs.
- **Expected result:** Signup, login, password reset, and email verification redirect cleanly.
- **Verification procedure:** Complete test signup and password reset on staging.
- **Failure symptoms:** `callback_failed` or redirect to `localhost:3000`.
- **Blocks launch:** Yes.

### 6. Storage Configuration
- **Required action:** Create `product-images` public bucket (6 MB limit, `image/jpeg`, `image/png`, `image/webp`, `image/avif`).
- **Responsible person:** DevOps.
- **Required configuration:** Bucket name `product-images`, public read, staff-only write.
- **Expected result:** Admin image uploads render on product pages.
- **Verification procedure:** Upload an image in `/admin/products/[id]` and load it on `/products/[slug]`.
- **Failure symptoms:** 403/404 on image upload or display.
- **Blocks launch:** Yes.

### 7. Razorpay Merchant Activation
- **Required action:** Complete Razorpay KYC and merchant activation for INR online payments.
- **Responsible person:** Business Owner.
- **Required configuration:** Business PAN, bank account, website policies & product pages live.
- **Expected result:** Razorpay account approved for test & live modes.
- **Verification procedure:** Razorpay Dashboard shows KYC approved.
- **Failure symptoms:** Live mode keys disabled.
- **Blocks launch:** Yes (for live payments).

### 8. Razorpay Test Credentials
- **Required action:** Configure `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (Test Mode `rzp_test_...`) in staging.
- **Responsible person:** DevOps.
- **Required configuration:** Matching Key ID and Secret.
- **Expected result:** `GET /api/health` reports `payments: "configured"`.
- **Verification procedure:** Open `/checkout`; payment-unavailable banner disappears.
- **Failure symptoms:** Checkout shows `Online payments are not enabled yet`.
- **Blocks launch:** Yes (for staging acceptance).

### 9. Razorpay Test Payment Verification
- **Required action:** Execute a test-mode checkout order on staging and verify capture.
- **Responsible person:** QA / Business Owner.
- **Required configuration:** Razorpay Test Mode enabled on staging.
- **Expected result:** Order transitions `pending` -> `paid` / `confirmed`, confirmation email/receipt PDF works.
- **Verification procedure:** Check `/admin/orders/[orderNumber]` and `/api/orders/[orderNumber]/invoice`.
- **Failure symptoms:** `400 Signature mismatch` or stuck `pending`.
- **Blocks launch:** Yes.

### 10. Razorpay Test Refund Verification
- **Required action:** Issue a partial and full test-mode refund from `/admin/orders/[orderNumber]`.
- **Responsible person:** QA / Business Owner.
- **Required configuration:** Captured test payment in staging.
- **Expected result:** `refunds` row created (`reserved` -> `processed`/`provider_pending`), `orders.payment_status` updates.
- **Verification procedure:** Verify refund appears in Razorpay Test Dashboard and admin order page.
- **Failure symptoms:** `refund_provider_failed` or `reconciliation_required`.
- **Blocks launch:** Yes.

### 11. Razorpay Webhook Endpoint
- **Required action:** Register `https://<domain>/api/payments/razorpay/webhook` in Razorpay Dashboard.
- **Responsible person:** Business Owner / DevOps.
- **Required configuration:** Subscribe to `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`.
- **Expected result:** Razorpay delivers events with HTTP `200` responses.
- **Verification procedure:** Send test webhook / inspect `payment_events` table.
- **Failure symptoms:** `400 Invalid signature` or `500` retries in Razorpay Dashboard.
- **Blocks launch:** Yes.

### 12. Razorpay Webhook Secret
- **Required action:** Set `RAZORPAY_WEBHOOK_SECRET` to the exact secret generated in Razorpay Webhooks settings.
- **Responsible person:** DevOps.
- **Required configuration:** Server-only env var `RAZORPAY_WEBHOOK_SECRET`.
- **Expected result:** Webhook HMAC-SHA256 verification succeeds.
- **Verification procedure:** Trigger test webhook and confirm `payment_events.processing_status = 'processed'`.
- **Failure symptoms:** `400` logged as `[razorpay/webhook] Invalid signature`.
- **Blocks launch:** Yes.

### 13. Razorpay Live Credentials
- **Required action:** Swap `rzp_test_...` keys for `rzp_live_...` keys + live `RAZORPAY_WEBHOOK_SECRET` ONLY after staging acceptance passes.
- **Responsible person:** Business Owner / DevOps.
- **Required configuration:** Production-only env vars.
- **Expected result:** Production accepts real INR payments.
- **Verification procedure:** Smoke test a ₹1–₹10 live order and refund it.
- **Failure symptoms:** Test modal opens in production or `401` from Razorpay API.
- **Blocks launch:** Yes.

### 14. Transactional Email Provider Setup
- **Required action:** Verify sending domain in Resend and set `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `BUSINESS_NOTIFICATION_EMAIL`.
- **Responsible person:** DevOps / Business Owner.
- **Required configuration:** SPF/DKIM DNS records verified in Resend.
- **Expected result:** `GET /api/health` reports `email: "configured"`; order/refund/cancellation emails deliver.
- **Verification procedure:** Submit `/contact` form and check inbox + `notification_logs`.
- **Failure symptoms:** Emails silently skipped or marked failed.
- **Blocks launch:** Recommended (orders still succeed without email).

### 15. Domain and HTTPS Configuration
- **Required action:** Point production domain DNS to hosting provider with TLS/HTTPS enforced.
- **Responsible person:** DevOps.
- **Required configuration:** `NEXT_PUBLIC_APP_URL=https://<domain>`.
- **Expected result:** Site loads over HTTPS with HSTS and valid certificate.
- **Verification procedure:** `curl -I https://<domain>/api/health`.
- **Failure symptoms:** Mixed content or wrong canonical/sitemap URLs.
- **Blocks launch:** Yes.

### 16. Scheduled Operations
- **Required action:** Set `CRON_SECRET` and schedule `POST /api/cron/release-reservations` (every 5 min) and `POST /api/internal/reconcile-payments` (every 5–10 min).
- **Responsible person:** DevOps.
- **Required configuration:** `Authorization: Bearer <CRON_SECRET>` header.
- **Expected result:** Expired unpaid reservations release automatically; stale/unknown payments & refunds reconcile.
- **Verification procedure:** Invoke both endpoints with `curl` and confirm HTTP `200`.
- **Failure symptoms:** `401 Unauthorized` or expired stock stays locked.
- **Blocks launch:** Yes.

### 17. Monitoring Configuration
- **Required action:** Configure uptime monitor on `GET /api/health` and log alerts for `[razorpay/*]`, `[reconcile-payments]`, and `500` responses.
- **Responsible person:** DevOps.
- **Required configuration:** Hosting log drain / uptime alert webhook.
- **Expected result:** Operators alerted within minutes of downtime or payment anomalies.
- **Verification procedure:** Trigger test alert.
- **Failure symptoms:** Silent failures go unnoticed.
- **Blocks launch:** Recommended.

### 18. Backup Verification
- **Required action:** Enable daily backups + PITR on hosted Supabase and perform a test restore to a scratch project.
- **Responsible person:** DevOps.
- **Required configuration:** Supabase Pro/Team backup settings.
- **Expected result:** Verified point-in-time restore capability.
- **Verification procedure:** Document restore test date and duration.
- **Failure symptoms:** No PITR available during incident.
- **Blocks launch:** Yes.

### 19. Business & Legal Settings
- **Required action:** Populate `NEXT_PUBLIC_CONTACT_*`, `NEXT_PUBLIC_BUSINESS_*`, `store_settings.shipping_zones`, and confirm GSTIN/tax invoice requirements per `LAUNCH_CHECKLIST.md`.
- **Responsible person:** Business Owner / Legal / CA.
- **Required configuration:** Env vars + `/admin/settings`.
- **Expected result:** Accurate contact details, PIN serviceability, and statutory compliance.
- **Verification procedure:** Review `/contact`, `/policies/*`, and sample receipt PDF.
- **Failure symptoms:** Missing support info or unconfirmed PINs.
- **Blocks launch:** Yes.

### 20. Final Production Smoke Tests
- **Required action:** After production deploy, verify `/`, `/fragrances`, `/api/health`, admin login, 1 live ₹10 order + receipt PDF + refund + webhook reconciliation.
- **Responsible person:** Business Owner + Engineer.
- **Required configuration:** Production deployment live.
- **Expected result:** End-to-end live flow verified with zero reconciliation flags left open.
- **Verification procedure:** Record order number, refund ID, and close out Phase 12.
- **Failure symptoms:** Any `500`, `401`, or reconciliation mismatch.
- **Blocks launch:** Yes.
