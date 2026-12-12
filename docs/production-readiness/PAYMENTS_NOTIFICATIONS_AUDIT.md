# Phase F7 — Payments & Notifications: Audit, Implementation & Verification

**Date:** 2026-12-12  
**Target Environment:** `http://localhost:3001` (connected to Supabase `wsxlrjqxtbrvhzwothlr`)  
**Scope:** Razorpay Integration (F7A), Webhooks & Payment Security (F7B), Refund Management (F7C), Resend Email Notifications (F7D), Customer & Admin Experience (F7E), Database & Architecture (F7F), and Verification (F7G).

---

## 1. Files & Migrations Changed

### Database Migration
- [202612120001_phase_f7_payments_notifications.sql](file:///Users/priyanshusrivastava/Google/Gurughantaal/supabase/migrations/202612120001_phase_f7_payments_notifications.sql) (applied as `phase_f7_payments_notifications`):
  - Added `signature_verified` (`boolean`) and `signature_verified_at` (`timestamptz`) to `public.payments`.
  - Added `record_payment_signature_verified(p_provider_order_id text, p_provider_payment_id text)` (`SECURITY DEFINER`, `service_role` only).
  - Added `metadata` (`jsonb`) and `updated_at` (`timestamptz` with `set_updated_at()` trigger) to `public.notification_logs`.
  - Added indexes: `payments_status_created_idx`, `payment_events_created_idx`, `notification_logs_order_created_idx`.

### Server & API
- [src/lib/payments/razorpay.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/payments/razorpay.ts): Added `isRazorpayTestMode()` helper.
- [src/app/api/payments/razorpay/verify/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/payments/razorpay/verify/route.ts): Persists `record_payment_signature_verified` on verified signatures and dispatches idempotent `order_confirmation`, `payment_pending`, and `payment_failure` notifications via `sendOrderEventEmail`.
- [src/app/api/payments/razorpay/webhook/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/payments/razorpay/webhook/route.ts): Extracts `providerPaymentId` from `refund.entity.payment_id` for refund webhooks in addition to payment events.
- [src/lib/payments/webhook-processor.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/payments/webhook-processor.ts): Triggers idempotent transactional emails on `payment.captured`/`order.paid`, `payment.failed` (only when not already paid), `refund.created`, and `refund.processed`.
- [src/lib/payments/reconciliation.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/payments/reconciliation.ts): Triggers idempotent `order_confirmation` email when background reconciliation captures a payment from an interrupted checkout session.
- [src/lib/notifications/email.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/notifications/email.ts): Added responsive, HTML-escaped Gurughantaal/Vasudhaiva transactional email renderer (`renderOrderEmailHtml`) and idempotent `dispatchIdempotentNotification` backed by `notification_logs` (`event_key` uniqueness, retry backoff, and failure logging).
- [src/lib/notifications/order-emails.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/notifications/order-emails.ts): Added `sendOrderEventEmail` covering all 9 order/payment/fulfilment/refund templates.
- [src/lib/commerce/orders.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/commerce/orders.ts) & [src/app/api/orders/[orderNumber]/route.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/api/orders/[orderNumber]/route.ts): Included safe `refunds` summary and payment timestamps in customer order responses.

### Customer & Admin UI
- [src/components/orders/order-view.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/components/orders/order-view.tsx): Added `pending_verification` status banner on payment retry, explicit expired payment window message, and Refund Status list showing refund amount, status, reason, Razorpay refund reference, and timestamp.
- [src/components/admin/admin-nav.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/components/admin/admin-nav.tsx): Added **Payments** navigation link (`/admin/payments`).
- [src/app/admin/payments/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/payments/page.tsx): Added Admin Payments & Notifications console with search (order number, Razorpay order/payment ID, email), status & date range filters, Webhook Events tab (`payment_events`), and Email Logs tab (`notification_logs`) with retry action.
- [src/app/admin/orders/[orderNumber]/page.tsx](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/orders/[orderNumber]/page.tsx): Added `signature_verified`, `error_code`/`error_description`, Razorpay webhook events, and notification delivery logs to Admin Order Detail.
- [src/app/admin/actions.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/app/admin/actions.ts): Wired `shipment_confirmation`, `delivery_confirmation`, `cancellation`, `refund_initiated`, `refund_completed`, and added `retryNotificationAction`.

### Tests
- [src/lib/__tests__/phase-f7-payments-notifications.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f7-payments-notifications.test.ts)
- [src/lib/__tests__/phase5-refunds-invoices.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase5-refunds-invoices.test.ts) (added `emailConfigured` to `@/lib/env` mock)
- [e2e/phase-f7-payments-notifications.spec.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/e2e/phase-f7-payments-notifications.spec.ts)

---

## 2. Architecture Overview

### Payment & Webhook Flow
1. **Initiation:** `POST /api/checkout` (or `POST /api/payments/razorpay/order` for retry) calls `begin_payment_initiation()` using `orders.total_paise` from the database, then creates/reuses a Razorpay order via the official `razorpay` SDK (`currency: "INR"`, `payment_capture: true`) and records `provider_order_id` via `complete_payment_initiation()`.
2. **Verification:** `POST /api/payments/razorpay/verify` enforces same-origin, rate limits, and `getOrderForAccess()`, verifies HMAC-SHA256 signature against persisted `provider_order_id`, fetches authoritative payment state from Razorpay (`fetchRazorpayPayment`), validates `providerPayment.order_id`, persists `signature_verified = true` via `record_payment_signature_verified()`, and captures atomically via `mark_payment_captured()`.
3. **Webhooks:** `POST /api/payments/razorpay/webhook` verifies `x-razorpay-signature` over raw body (`timingSafeEqual`), claims the event idempotently in `payment_events` via `claim_webhook_event()`, processes `payment.authorized`, `payment.captured`, `order.paid`, `payment.failed`, `refund.created`, `refund.processed`, and `refund.failed`, and safely ignores out-of-order failures after capture.
4. **Reconciliation:** `POST /api/internal/reconcile-payments` (protected by `CRON_SECRET`) claims stale/uncertain payments, webhooks, and refunds with `SKIP LOCKED` and reconciles interrupted checkout sessions against Razorpay.

### Refund Flow
- Admin initiates full or partial refund via `refundOrderAction` (`requireAdminClient()`).
- `executeAdminRefund` reserves refund capacity in `public.refunds` via `admin_initiate_refund()` **before** calling `refundRazorpayPayment()`.
- Timeout/uncertain outcomes remain reserved (`outcome_unknown`) and are recovered by receipt/notes via `fetchRazorpayPaymentRefunds()` without duplicate provider refunds.
- `mark_payment_captured` / `admin_finalize_refund` / `process_refund_webhook` keep `orders.payment_status` (`paid`, `partially_refunded`, `refunded`) consistent.

### Email Notification Flow
- `sendOrderEventEmail` builds responsive Gurughantaal/Vasudhaiva HTML emails containing order number, itemized products, quantities, amounts, shipping address, and tracking/refund details.
- `dispatchIdempotentNotification` inserts/checks `notification_logs` keyed by `event_key` (e.g. `order_confirmation:<orderId>`), skips duplicates where `status = 'sent'`, retries transient Resend errors with backoff, and records `attempts`, `status`, `last_error`, and `sent_at`.

---

## 3. Environment Variables Required (Names Only)

- **Razorpay (Test Mode first):**
  - `NEXT_PUBLIC_RAZORPAY_KEY_ID` (public Test Mode key ID `rzp_test_...`)
  - `RAZORPAY_KEY_ID` (server-side Test Mode key ID `rzp_test_...`)
  - `RAZORPAY_KEY_SECRET` (server-side only; never expose to browser)
  - `RAZORPAY_WEBHOOK_SECRET` (server-side only; for `x-razorpay-signature`)
- **Resend:**
  - `RESEND_API_KEY` (server-side only)
  - `EMAIL_FROM` (verified sender, e.g. `Vasudhaiva <orders@yourdomain.com>`)
  - `EMAIL_REPLY_TO` (support reply-to address)
  - `BUSINESS_NOTIFICATION_EMAIL` (optional internal alert recipient)
- **Internal Operations:**
  - `CRON_SECRET` (Bearer token for `/api/internal/reconcile-payments` and `/api/cron/release-reservations`)

---

## 4. Razorpay & Resend Dashboard Configuration Steps

### Razorpay Dashboard (Test Mode)
1. Switch the Razorpay Dashboard toggle to **Test Mode**.
2. Go to **Account & Settings → API Keys → Generate Test Key** and copy `Key ID` (`rzp_test_...`) and `Key Secret` into `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, and `RAZORPAY_KEY_SECRET`.
3. Go to **Account & Settings → Webhooks → Add New Webhook**:
   - **Webhook URL:** `https://<your-domain>/api/payments/razorpay/webhook`
   - **Secret:** Generate a high-entropy secret and set `RAZORPAY_WEBHOOK_SECRET`.
   - **Active Events:** `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`.

### Resend Dashboard
1. Add and verify your sending domain (**Domains → Add Domain** and configure SPF/DKIM DNS records).
2. Create an API key (**API Keys → Create API Key**) with sending permissions and set `RESEND_API_KEY`.
3. Set `EMAIL_FROM` to an address on your verified domain and `EMAIL_REPLY_TO` to your support inbox.

---

## 5. Feature Status Matrix

| Feature | Status | Notes |
| :--- | :--- | :--- |
| Razorpay server SDK & Test Mode integration (F7A) | **PASS** | Implemented & unit-tested; live Razorpay sandbox calls **BLOCKED** until Test Mode keys are added to `.env.local` |
| Signature verification & persistence (`signature_verified`) | **PASS** | Verified in unit tests & SQL regression |
| Payment retry, failed, cancelled, pending & expired flows | **PASS** | Verified in unit tests & UI |
| Webhook signature verification & idempotency (F7B) | **PASS** | Raw-body HMAC `timingSafeEqual` + `claim_webhook_event` |
| Out-of-order & duplicate webhooks + reconciliation | **PASS** | Verified in unit tests & SQL regression |
| Full & partial refunds + idempotency (F7C) | **PASS** | Verified in unit tests, SQL regression & UI |
| Resend 9 transactional templates & idempotent log (F7D) | **PASS** | Implemented & unit-tested; live email delivery **BLOCKED** until `RESEND_API_KEY` & `EMAIL_FROM` are set |
| Customer payment/refund visibility & mobile UX (F7E) | **PASS** | Verified on `http://localhost:3001` desktop & mobile |
| Admin `/admin/payments` console & order logs (F7E) | **PASS** | Search, status/date filters, webhooks, email logs & retry |
| Statutory GST tax invoice issuance | **BLOCKED** | Merchant `store_settings.gstin` remains `null` |

---

## 6. Verification & Test Results

- **ESLint (`npm run lint`):** **PASS** (0 errors, 0 warnings).
- **TypeScript (`npm run typecheck`):** **PASS** (0 errors).
- **Vitest (`npm test -- --run`):** **PASS** (15 test files, 105/105 tests passed, including 9 new Phase F7 tests in [phase-f7-payments-notifications.test.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/src/lib/__tests__/phase-f7-payments-notifications.test.ts)).
- **Production Build (`npm run build`):** **PASS** (55/55 routes built, including `/admin/payments`).
- **Database Regression (`wsxlrjqxtbrvhzwothlr`, rolled-back transaction):** **PASS** (`create_order`, `begin_payment_initiation`, `record_payment_signature_verified`, `mark_payment_captured`, out-of-order `mark_payment_failed`, `claim_webhook_event` idempotency, unauthorized refund guard, partial/full `admin_initiate_refund` + `admin_finalize_refund`, `notification_logs`).
- **Live Playwright (`PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test --workers=1`):** **64 passed, 12 skipped** (including [e2e/phase-f7-payments-notifications.spec.ts](file:///Users/priyanshusrivastava/Google/Gurughantaal/e2e/phase-f7-payments-notifications.spec.ts) on Desktop Chrome & Mobile Pixel 7).
- **Database Isolation Check (`wsxlrjqxtbrvhzwothlr`):** `13` development products preserved, `4` active sample shipping zones preserved, `0` orders, `0` active stock reservations, `store_settings.gstin` = `null`.

### Captured Screenshots (`scratch/`)
- `f7-customer-order-desktop.png`
- `f7-customer-order-mobile.png`
- `f7-admin-payments-desktop.png`
- `f7-admin-notifications-desktop.png`

### Remaining Blockers & Manual Setup
1. **Razorpay Test Mode Credentials:** `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are currently blank in `.env.local`; live Razorpay Checkout modal & webhook delivery cannot execute until configured.
2. **Resend Credentials:** `RESEND_API_KEY` and `EMAIL_FROM` are currently blank in `.env.local`; live email sending cannot execute until configured.
3. **Merchant GSTIN:** `store_settings.gstin` is `null`; statutory GST tax invoices remain intentionally blocked.
