# Gurughantaal (Vasudhaiva) — Test Matrix

**Last Updated:** 2026-12-09

---

| Domain | Unit / Integration (Vitest) | SQL / RLS (Postgres 17) | Concurrency (`*.mjs`) | Browser (Playwright) | External Pending (Phase 12) |
| --- | --- | --- | --- | --- | --- |
| Pricing, Coupons & Tax | `admin-validation.test.ts` | `phase3_financial_test.sql` | `phase3_concurrency_test.mjs` (7/7) | — | — |
| Inventory & Catalogue | `admin-validation.test.ts` | `phase2_commerce_test.sql`, `admin_operations_test.sql` | `phase2_concurrency_test.mjs` (8/8) | `/fragrances` | Supabase Storage upload |
| Checkout Idempotency & Payments | `phase4-payments.test.ts` (13/13) | `phase4_payment_test.sql` | `phase4_concurrency_test.mjs` (8/8) | `/checkout` (unconfigured) | Razorpay sandbox checkout & webhooks |
| Refunds, Fulfilment & Receipts | `phase5-refunds-invoices.test.ts` (7/7) | `phase5_refunds_orders_test.sql` | `phase5_concurrency_test.mjs` (5/5) | `/api/orders/.../invoice` gate | Razorpay sandbox refund |
| Auth, RLS, Rate Limits & Privacy | `phase6-security.test.ts` (4/4) | `phase6_security_test.sql` | — | `/admin/*`, `/api/cron/*`, `/api/internal/*` | Hosted Supabase Auth |
| Shipping & Storefront | `phase7-storefront.test.ts` (3/3), `policies.test.ts`, `fragrances.test.ts`, `utils.test.ts`, `validation.test.ts` | — | — | `smoke.spec.ts`, `responsive-seo-security.spec.ts` (25/25) | Live courier / PIN matrix |
