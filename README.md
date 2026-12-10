# Vasudhaiva — Agarbatti & Dhupbatti

A production-oriented storefront and commerce backend for the Vasudhaiva incense brand, built with Next.js App Router, React, TypeScript, Tailwind CSS, Supabase, Razorpay, Zustand, Zod and React Hook Form.

The visual system follows the supplied brand references: deep midnight blue, parchment gold, Devanagari display typography, the Vasudhaiva emblem and the sage-and-Earth hero artwork.

---

## Current status

| Area | Status |
| --- | --- |
| Public pages: Home, Our Fragrances, Product, About, Why Vasudhaiva, Contact | Implemented |
| Catalogue filters, product gallery, cart drawer, cart page | Implemented |
| Checkout UI, server-side pricing, Razorpay order creation | Implemented, requires credentials |
| Payment verification, webhook, stock reservation, expiry | Implemented, requires credentials |
| Auth: sign in, sign up, password reset, callback, sign out | Implemented, requires Supabase |
| Account: dashboard, orders, addresses, profile, wishlist | Implemented, requires Supabase |
| Admin: dashboard, products, variants, stock, orders, enquiries, settings, content | Implemented, requires Supabase + admin role |
| Policies, bulk enquiries, track order, 404/error, sitemap/robots | Implemented |
| Unit tests and Playwright smoke tests | Implemented |
| Live deployment, payment acceptance, email delivery | **Not performed — requires approval and credentials** |

> **Important:** the repository is intentionally honest in an unconfigured environment. Without Supabase credentials the catalogue runs in a clearly labelled preview mode with no purchasable variants. Without Razorpay credentials checkout is blocked. No payment success is ever simulated.

---

## Quick start

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open <http://localhost:3000>.

With no environment variables, the public site works in preview mode. Cart pricing, checkout, accounts, admin, contact persistence and payments require the services described in [`docs/deployment.md`](docs/deployment.md).

### Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm run start      # production server
npm run typecheck  # strict TypeScript
npm run lint       # ESLint
npm test           # Vitest unit tests
npm run test:e2e   # Playwright smoke tests
```

---

## Architecture

```
src/
  app/
    (store)/          Public storefront, cart, checkout, orders, account
    (auth)/           Sign in, sign up, password reset
    admin/            Guarded staff/admin area
    api/              Checkout, payments, orders, wishlist, contact, cron
  components/         Brand, layout, catalogue, cart, checkout, account, admin
  lib/
    commerce/         Server-authoritative pricing and order access
    payments/         Razorpay client, signatures, refunds
    supabase/         Browser, auth (cookie-aware) and admin clients
    validation/       Zod schemas shared by forms and APIs
  store/              Zustand cart and UI stores
supabase/
  migrations/         Schema, RLS, storage, transactional commerce functions
  seed/               Fragrance and draft-product seed
```

### Commerce safety model

- Cart totals are always recalculated on the server from database prices; client totals are display-only.
- `create_order` is a transactional PostgreSQL function that re-validates stock, creates the order, reserves stock and records the payment attempt.
- Idempotency keys prevent duplicate orders from retries.
- Guest order access uses a 256-bit random token; only its SHA-256 hash is stored.
- Payment verification requires a valid Razorpay signature **and** a provider status of `captured` **and** an exact amount/currency match before the order is marked paid.
- Webhooks are signature-verified and idempotent through `payment_events`.
- Unpaid reservations expire and are released by `/api/cron/release-reservations`.
- Commerce SQL functions are `security definer`, revoked from `anon`/`authenticated`, and granted only to `service_role`.
- Admin writes rely on Supabase RLS policies and an assigned `admin` or `staff` role.

### Preview mode

When Supabase is not configured:

- `getFragranceCatalogue()` returns the thirteen supplied fragrance concepts.
- Product pages clearly show that pricing and availability are being finalised.
- Add-to-cart is disabled for preview products.
- Checkout displays a configuration notice and cannot create an order.

---

## Brand assets

All supplied artwork lives in `public/assets` and source references are kept in `docs/references`. The logo, hero artwork, Earth horizon, ritual photography, product illustrations, favicons and Open Graph image are used as supplied. Product illustrations are extracted from the supplied reference cards and may be softer than ideal; they can be replaced through the catalogue without changing the design system.

---

## Documentation

- [Deployment and service setup](docs/deployment.md)
- [Security model](docs/security.md)
- [Admin setup](docs/admin-setup.md)
- [Final GO/NO-GO report](docs/GO-NO-GO.md)
