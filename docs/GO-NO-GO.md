# Final GO / NO-GO Report — Vasudhaiva Storefront

**Date:** 2026-12-07
**Scope:** Public storefront, commerce backend, accounts, admin tools, documentation.
**Verdict: NO-GO for live launch** — pending external credentials, acceptance testing and final business sign-off.

---

## What was verified in this final pass

| Check | Result |
| --- | --- |
| `npm run typecheck` (strict TypeScript) | ✅ Pass |
| `npm run lint` (ESLint, Next config) | ✅ Pass (0 errors) |
| `npm run build` (production Next.js build) | ✅ Pass |
| `npm test` (Vitest unit tests) | ✅ 4 files, 33 tests passed |
| Playwright smoke suite (Chromium, desktop + mobile) | ✅ 24/24 passed |
| Public route smoke (`/`, `/fragrances`, product, policies, auth) | ✅ All returned expected status codes |
| Browser QA (in-app Chromium) | ✅ Home, catalogue, product, checkout, admin all render without console errors |
| Production build runtime | ✅ Hydration completes; empty-cart heading renders |
| Dev server runtime (`next dev`) | ✅ Hydration completes after `allowedDevOrigins` fix |

## Issue found and resolved during final QA

- **Dev-mode hydration stall:** client-hydrated pages (`/cart`, `/checkout`) stayed on the SSR skeleton under `next dev` while the equivalent production build hydrated correctly.
- **Root cause:** the Next.js dev server flagged the HMR dev resource as cross-origin and blocked it for the automated test browser (`allowedDevOrigins` was missing), leaving the dev runtime in a blocked state.
- **Fix:** added `allowedDevOrigins: ["127.0.0.1", "localhost"]` to `next.config.ts` for the development environment and restarted the dev server.
- **Re-verification:** after the restart, the full Playwright suite passed (24/24, desktop + mobile), including the previously failing `/cart` and `/checkout` hydration assertions. The production build was verified to hydrate correctly as well.

## Mobile responsiveness pass (2026-12-05)

Audited with Playwright device emulation (touch enabled) at 320, 360, 375, 390, 412 and 430 px portrait plus 667×375 landscape. A device sweep of 10 storefront routes × 7 viewports (70 checks) reported **zero horizontal overflow and zero console errors**.

| Defect found | Root cause | Fix |
| --- | --- | --- |
| Horizontal scroll (389 px content in a 320–360 px viewport); hamburger pushed off-screen | `.btn-gold` sets `display: inline-flex` in unlayered CSS, overriding Tailwind's `hidden` on the header CTA, so "Shop Now" rendered on mobile | Wrapped the CTA in a `<span className="ml-1 hidden md:inline-flex">` so visibility is controlled on an element whose display class is Tailwind's |
| Header cramped at 320 px | Logo at `max-h-16` (~188 px) plus three 44 px icon buttons exceeded the 288 px container | Header-scoped logo sizing (`max-h-11 sm:max-h-14 lg:max-h-16` via new `imageClassName` prop; footer logo unchanged), tightened container/icon gaps, `shrink-0` on icon group |
| Cart line-item controls below the 44 px touch guideline | `h-8 w-8` (32 px), then 36 px visually (44 px would overflow the row at 320 px) | Kept the 36 px visual, extended the effective target to 44×44 with an `::after` inset overlay; verified by hit-testing 3 px outside every edge and tapping outside the visual bounds |
| Drawer close button slightly small and could sit over the drawer heading | 40 px button at `right-4`, header padding `pr-12` | Close button now 44×44 at `right-3 top-3`; cart header padding raised to `pr-16` |
| iOS zoom on form focus | Inputs below 16 px | `.field` / `.field-dark` set to `1rem` under 768 px |
| Mobile nav could be clipped by notches/browser chrome | No safe-area padding or scroll containment | Safe-area bottom padding on nav/footer of the drawer, `overscroll-contain` on scroll regions |

Verification after the fixes: touch-tapping the hamburger opens the navigation drawer (7 links, closes on navigation), the cart button opens the cart drawer (closes via its own close button), and the header keeps the logo, cart and hamburger fully inside the viewport at every tested width. Desktop layout is unchanged (`md`/`lg` checks: nav visible from `lg`, no overflow). Mobile styles are additive only; no business logic, pricing, catalogue or checkout code was modified.

## Super Admin operations pass (2026-12-05, re-verified 2026-12-07)

The admin area now covers the operational scope that was missing from the initial build. Route access remains gated by `getCurrentProfile()` in `src/app/admin/layout.tsx`, and every server action re-checks `requireStaffClient()` (admin + staff) or `requireAdminClient()` (admin only) before touching data.

| Area | Implemented |
| --- | --- |
| Dashboard | `admin_dashboard_metrics` cards for net revenue (refunds deducted), paid vs total orders, AOV, refunds, customers, sellable inventory units/value, low stock, active coupons, plus fulfilment/payment breakdowns; graceful fallback when the migration is absent |
| Catalogue | Product creation as an unpublished draft with an inactive first variant; category assignment; additional pack variants; variant pricing, MRP validation, GST, stock and low-stock threshold; product images uploaded to Supabase Storage with signature sniffing, alt text, ordering and deletion |
| Publishing guard | A product cannot be published or toggled live without at least one active variant whose verified selling price is above zero; an active variant cannot be saved at zero price, and the last active priced variant on a published product cannot be deactivated |
| Categories | Create, inline rename/slug edit, activation toggle, usage counts and admin-only delete with in-use protection |
| Orders | Search and payment/fulfilment filters (including `partially_refunded`); fulfilment updates go through `admin_update_fulfilment`, which re-checks the staff role, persists the internal note on the status-history row and refuses to reopen a cancelled order; unpaid-order cancellation releases stock reservations and coupon usage transactionally; Razorpay-backed refunds with amount reconciliation and refund history; cancellation and refund notification emails when email is configured |
| Refunds | Admin-only. Razorpay is called first; only a successful provider response is recorded. A provider `processing` state is stored as processing and left for the webhook to finalise. If local recording fails, the provider refund reference is surfaced for manual reconciliation instead of retrying and double-refunding |
| Customers | Staff-only overview RPC with roles, order counts, lifetime paid value and last order; admin-only staff/admin role grant and revoke, with self-change and last-administrator protection |
| Coupons | Admin-only create/edit/toggle/delete, percentage or fixed discounts, minimum order, usage limits, IST date-time parsing, expiry and usage reporting |
| Settings | Business identity, contact/bulk email validation, GSTIN, hours, flat delivery/free-shipping threshold, announcement banner, logo URL, default GST rate and tax-inclusive flag, Instagram/Facebook/YouTube/X links |
| Storefront wiring | The saved announcement banner and logo now render in the storefront header and mobile drawer, with the bundled logo as fallback |
| Audit | Mutations call `log_admin_action`; audit unavailability is intentionally non-fatal so it cannot roll back a successful business change |

### Database security added

`supabase/migrations/202612050001_admin_operations.sql` adds:

- `admin_dashboard_metrics`, `admin_customer_overview`, `admin_cancel_order`, `admin_update_fulfilment`, `admin_record_refund` and `log_admin_action` as `SECURITY DEFINER` functions with `search_path = public`.
- Explicit role re-checks (`is_staff()` / `is_admin()`) inside each function; execute is revoked from `public`/`anon` and granted only to `authenticated`.
- Column-level grants on `orders`: staff may update fulfilment fields, notes and cancellation time, but **not** `payment_status` or totals. Payment state is writable only through the service-role commerce functions.
- No direct DML grant on `refunds`; rows can only be created through `admin_record_refund`, which re-checks the administrator role, rejects duplicate provider references and reconciles the refund total.
- `coupon_redemptions_usage_sync` trigger so releasing a reservation decrements `coupons.usage_count`, fixing drift in the original commerce functions.

### Verification evidence (latest re-run)

| Check | Result |
| --- | --- |
| `npm run typecheck` | ✅ Pass |
| `npm run lint` | ✅ Pass (0 errors) |
| `npm run build` | ✅ Pass (all admin routes compiled, including `/admin/products/new`, `/admin/categories`, `/admin/coupons`, `/admin/customers`) |
| `npm test` | ✅ 5 files, 44 tests passed (added slug, coupon, rupee, tax, image-signature, UUID, bundled-asset-path and IST-date parsing) |
| Playwright smoke (Chromium desktop + Pixel 7) | ✅ 34/34 passed, including the admin gate for every new admin route |
| Postgres 17 migration + RLS harness | ✅ Schema, commerce functions, seed and admin migration applied; `supabase/tests/admin_operations_test.sql` reports **all assertions passed**, **RLS assertions passed**, **write-privilege assertions passed**, **processing-refund assertions passed** and **fulfilment-note assertions passed** |
| Responsive regression | ✅ 72 checks (10 storefront routes × 6 widths plus 6 admin routes × 2 widths): zero horizontal overflow, zero console errors |
| Storefront regression | ✅ Home, catalogue, product, cart, checkout, policies, auth and 404 unchanged; checkout still reports unconfigured payments honestly |

### Admin-specific blockers

- The authenticated admin experience (dashboard cards, forms, image upload, cancellation, refund) **has not been exercised end to end** because this workspace has no Supabase project or credentials. The route gate, build output, database functions and pure validation logic are verified; the signed-in UI is not.
- Administrator bootstrap still requires a manually assigned `admin` row in `user_roles`; there is deliberately no self-service elevation or hardcoded credential.
- Refund acceptance testing needs Razorpay test-mode keys and webhook delivery. No refund was simulated or marked successful locally.
- Store settings were validated at the parsing and database layers, not against a live Storage bucket or hosted email provider.

## Outstanding launch blockers (NO-GO)

1. **Supabase credentials** (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are not configured in this workspace, so:
   - live catalogue cannot be served from the database;
   - checkout/payment/stock flows cannot be exercised end to end.
2. **Razorpay credentials** (`NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) are not configured, so:
   - checkout cannot create live orders;
   - payment capture/refund/webhook flows cannot be acceptance-tested.
   - Live payments must not be enabled.
3. **Transactional email** (`RESEND_API_KEY`, `EMAIL_FROM`, …) is optional but unverified, so order/concierge confirmations are not deliverability-tested.
4. **Admin bootstrap**: an administrator account and role assignment must be completed in Supabase before admin tools can be exercised.
5. **Final business sign-off**: pricing, pack sizes, stock, shipping charges, tax treatment, legal copy, certifications and claims must be reviewed by the business/legal team.
6. **Final product photography**: extracted illustrations should be replaced with final commissioned artwork before broad launch.
7. **Security hardening**: CSP `'unsafe-inline'` for scripts should be tightened (nonce/hash based) after Razorpay checkout is fully acceptance-tested.
8. **Performance/load**: no load or penetration test has been performed.

## Go criteria

The store may be considered for launch only when ALL of the following are true:

- [ ] Supabase project provisioned, migrations applied, seed loaded, RLS policies active.
- [ ] Admin account created and granted `admin`/`staff` role.
- [ ] Razorpay **test mode** keys configured; checkout → order → payment → capture flow verified with test transactions.
- [ ] Webhook signature verification and refund flow verified.
- [ ] Email delivery verified through Resend/SMTP.
- [ ] Production build passes `typecheck`, `lint`, unit tests and e2e smoke.
- [ ] Dev server hydration issue resolved and re-verified.
- [ ] Legal, tax, pricing and content sign-off obtained from the business.
- [ ] Final GO/NO-GO sign-off recorded by the project owner.

**Current status: not met — launch is not approved.**
