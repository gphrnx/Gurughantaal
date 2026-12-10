# Security model

This document summarises the implemented controls and the residual risks that must be reviewed before launch.

## Authentication and authorization

- Supabase Auth handles email/password authentication. Sessions are stored in HTTP-only cookies via `@supabase/ssr`.
- `src/proxy.ts` refreshes the session and redirects unauthenticated users away from `/account` and `/admin`.
- The admin layout independently checks the current profile and role; middleware alone is never treated as authorization.
- Roles live in `public.user_roles` (`customer`, `staff`, `admin`).
- Row-level security is enabled on all application tables.
- Admin/staff writes are enforced by RLS, not only by UI visibility.
- `settings`, `content_pages`, coupon and customer-role writes require the `admin` role; `staff` can manage catalogue, categories, inventory, orders and enquiries, and see settings read-only.
- Category deletion and Razorpay refunds are admin-only.
- The browser only ever receives the Supabase anon key.

## Database functions

Commerce functions are defined with `security definer`, use a fixed `search_path`, are revoked from `anon` and `authenticated`, and are granted only to `service_role`:

- `consume_rate_limit`
- `create_order`
- `mark_payment_captured`
- `mark_payment_failed`
- `release_expired_reservations`
- `cancel_unpaid_order`

This prevents a signed-in customer from calling order/payment mutation functions directly.

Admin operations use a separate set of `security definer` functions, each of which re-checks `is_staff()` or `is_admin()` and sets a fixed `search_path`:

- `admin_dashboard_metrics` (staff-only read)
- `admin_customer_overview` (staff-only read)
- `admin_cancel_order` (staff-only; releases reservations and coupon usage for unpaid orders)
- `admin_update_fulfilment` (staff-only; persists the fulfilment state and internal note)
- `admin_record_refund` (admin-only; reconciles the provider refund and rolls up payment status)
- `log_admin_action` (staff-only audit insert)

These are revoked from `public`/`anon` and granted only to `authenticated`, because the role check happens inside the function. Direct writes are restricted in addition:

- `orders` has column-level update grants for staff: fulfilment fields, notes and cancellation time only. `payment_status`, totals and customer contact fields cannot be edited directly.
- `refunds` has no direct DML grant; rows are created only by `admin_record_refund`.
- `coupon_redemptions_usage_sync` reconciles `coupons.usage_count` when a reservation is released.

## Admin input validation

- Slugs, coupon codes, money, GST rates, tax configuration, social URLs and banner text are parsed by pure helpers in `src/lib/admin/validation.ts` and unit tested.
- Product image uploads are limited to 5 MB and the file signature is checked against JPEG, PNG, WebP or AVIF rather than trusting the browser MIME type.
- Logo overrides are limited to bundled `/assets/...` image paths or public Supabase Storage URLs.
- Store times entered in the admin are parsed as IST (UTC+05:30), independent of the server timezone.

## Payments

- Razorpay is the only payment provider.
- The server creates the order and reserves stock before creating a Razorpay order.
- Checkout requires an idempotency key; retries return the existing order instead of duplicating it.
- Payment verification checks:
  1. HMAC-SHA256 signature over `order_id|payment_id`
  2. provider status is `captured`
  3. provider amount and currency exactly match the database order
  4. the payment reference belongs to the order
- Webhooks verify `x-razorpay-signature` against the raw request body and are idempotent via `payment_events(provider, event_id)`.
- Payment status is never accepted from the browser.
- Card numbers, UPI PINs, CVVs and banking credentials never reach Vasudhaiva servers.
- Refunds are server-side only and require an admin-authenticated flow. The admin UI intentionally does not allow manual payment-status edits.

## Guest order access

- Guest orders receive a 256-bit random token generated with `crypto.randomBytes(32)`.
- Only a SHA-256 hash is stored in `orders.guest_access_token_hash`.
- Tokens are compared with `timingSafeEqual`.
- The token is re-issued on an idempotent checkout retry so the customer can still open the order.
- Order APIs require either the guest token or an authenticated owner; staff access is separate.
- Order pages are `noindex`.

## Input validation and abuse controls

- All API inputs are parsed with Zod; request bodies are size-limited.
- Same-origin checks protect state-changing browser APIs.
- Rate limits are stored in PostgreSQL and fail closed on database errors.
- IP addresses used for rate limiting are HMAC-hashed, not stored raw.
- Contact forms include a honeypot and server-side validation.
- The contact form persists enquiries only when the database is configured; it does not silently pretend to send.
- Security headers are set in `next.config.ts`: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` and a Content Security Policy.
- The CSP currently permits `'unsafe-inline'` scripts for Next.js hydration and Razorpay compatibility. This is a documented residual risk; tighten with nonces once the payment integration is finalised and tested.

## Data protection

- Order and payment records are retained for accounting and legal purposes.
- Customers can request account deletion from `/account/profile`; the request is recorded in `user_deletion_requests` for review.
- Addresses and wishlists are scoped to the authenticated user by RLS.
- Product images are public by design. Private documents use a separate private bucket with staff-only access.
- The service-role key must only exist in server environments.

## Secrets

Never commit `.env.local`. Required secrets:

- `SUPABASE_SERVICE_ROLE_KEY`
- `RAZORPAY_KEY_SECRET`
- `RAZORPAY_WEBHOOK_SECRET`
- `RESEND_API_KEY`
- `CRON_SECRET`
- `CONTACT_RATE_LIMIT_SECRET`

Rotate any secret that has been exposed. Use separate Supabase/Razorpay projects for development and production.

## Residual risks before launch

1. Supabase, Razorpay and email credentials have not been configured in this workspace, so live flows are unverified.
2. CSP allows inline scripts.
3. No third-party penetration test or load test has been performed.
4. Email deliverability depends on correct SMTP/Resend domain verification.
5. Courier serviceability is not integrated; checkout does not promise a delivery date.
6. Admin actions rely on correct role assignment; review the `user_roles` table before launch.
7. Product illustrations are extracted from reference cards and should be replaced with final photography.
8. Tax and shipping configuration must be reviewed by the business/accountant before live sales.
