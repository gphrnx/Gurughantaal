# Deployment

This document describes a production deployment on Vercel with Supabase and Razorpay. Do not enable live payments until the acceptance checklist in [`GO-NO-GO.md`](GO-NO-GO.md) has passed.

## 1. Prerequisites

- Node.js 22+ and npm
- A Supabase project (PostgreSQL 15+)
- A Razorpay account in **test mode** for acceptance
- Optional: a Resend account for transactional email
- Optional: a cron runner (Vercel Cron or any scheduler)

## 2. Install and verify locally

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
```

## 3. Configure environment variables

Copy `.env.example` to `.env.local` and fill in values. Never commit `.env.local`.

Required for commerce:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Canonical origin, used for redirects and absolute URLs |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (RLS-protected) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for transactional commerce functions |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Razorpay checkout key shown to the browser |
| `RAZORPAY_KEY_ID` | Razorpay server key |
| `RAZORPAY_KEY_SECRET` | Razorpay server secret |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook signing secret |

Required for scheduled reservation release:

| Variable | Purpose |
| --- | --- |
| `CRON_SECRET` | Bearer token required by `/api/cron/release-reservations` |

Optional:

- `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `BUSINESS_NOTIFICATION_EMAIL` — acknowledgement and notification email
- `CONTACT_RATE_LIMIT_SECRET` — HMAC secret for hashed rate-limit keys (falls back to the service role key)
- `NEXT_PUBLIC_CONTACT_*`, `NEXT_PUBLIC_BUSINESS_*`, social URLs — public business details

**Never** expose `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` to the browser. They are read only by server modules that import `server-only`.

## 4. Apply database migrations

Using the Supabase CLI:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

Or run the SQL files in order in the Supabase SQL editor:

1. `supabase/migrations/202612040001_initial_schema.sql`
2. `supabase/migrations/202612040002_commerce_functions.sql`
3. `supabase/seed/seed.sql`
4. `supabase/migrations/202612050001_admin_operations.sql`

The admin operations migration adds dashboard metrics, customer overview, unpaid-order cancellation, provider-confirmed refunds, audit logging and the write grants that keep payment status out of staff reach. Apply it before opening `/admin`.

The seed creates the thirteen fragrances and draft product rows. It does not invent prices, pack sizes, stock or reviews.

## 5. Configure Supabase Auth

In Supabase → Authentication:

- Enable email/password sign-in.
- Set the Site URL to your production origin.
- Add redirect URLs:
  - `https://<your-domain>/auth/callback`
  - `http://localhost:3000/auth/callback` for local testing
- Configure a custom SMTP provider before inviting real customers. The built-in email service is rate-limited and intended for testing.

The `handle_new_user` trigger creates a profile and a default `customer` role on sign-up.

## 6. Create the first administrator

After signing up, assign the admin role in the SQL editor:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where email = 'owner@example.com'
on conflict (user_id, role) do nothing;
```

Sign out and back in. Visit `/admin`. See [`admin-setup.md`](admin-setup.md) for staff roles and catalogue onboarding.

## 7. Configure storage

The initial migration creates a public `product-images` bucket and a private `private-documents` bucket with staff-only write policies. Upload product images through Supabase Storage, then add rows to `product_images` with public URLs.

## 8. Configure Razorpay

1. Create a Razorpay account and stay in **test mode**.
2. Copy the key ID and key secret into the environment variables.
3. Create a webhook pointing to:

   ```
   https://<your-domain>/api/payments/razorpay/webhook
   ```

4. Subscribe to at least:
   - `payment.captured`
   - `payment.failed`
   - `order.paid`
5. Copy the webhook secret into `RAZORPAY_WEBHOOK_SECRET`.
6. Use test cards/UPI to run the acceptance flow.

The checkout route creates a Razorpay order only after the database order and stock reservation succeed. Verification and webhooks both require signature checks and amount/currency matches.

## 9. Configure cron

Schedule a daily or hourly request to:

```
GET https://<your-domain>/api/cron/release-reservations
Authorization: Bearer <CRON_SECRET>
```

Vercel Cron example (`vercel.json`):

```json
{
  "crons": [
    {
      "path": "/api/cron/release-reservations",
      "schedule": "*/30 * * * *"
    }
  ]
}
```

The endpoint releases expired stock reservations and cancels unpaid orders. It is safe to run repeatedly.

## 10. Deploy

Deploy to Vercel (or another Node.js host) with the environment variables set. The app uses the Next.js App Router and Node.js runtime for commerce APIs.

After deployment:

- Confirm `/api/health` returns healthy.
- Confirm the sitemap and robots files resolve.
- Confirm security headers are present.
- Run the Playwright smoke suite against the deployed URL:

  ```bash
  PLAYWRIGHT_BASE_URL=https://<your-domain> npm run test:e2e
  ```

## 11. Operational notes

- Product prices are stored as integer paise. The admin form accepts rupees and converts to paise.
- Order totals are tax-inclusive: `total = subtotal - discount + shipping`.
- Tax is displayed as an informational breakdown and is not added on top of the total.
- Never edit payment status manually. Refunds must go through the verified Razorpay flow so provider and database state stay consistent.
- Keep `NEXT_PUBLIC_APP_URL` accurate; it is used for email links, canonical URLs and absolute metadata.
