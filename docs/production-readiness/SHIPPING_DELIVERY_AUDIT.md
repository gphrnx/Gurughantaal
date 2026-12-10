# Phase F4 — Shipping & Delivery Audit

**Date:** 2026-12-10  
**Environment:** Local Next.js (`http://localhost:3001`) + Hosted Supabase (`wsxlrjqxtbrvhzwothlr`) + Local PostgreSQL (`vasudhaiva-pg`)

---

## 1. Executive Summary

Phase F4 audited and completed end-to-end shipping and delivery functionality across admin configuration, storefront PIN-code lookup, cart estimation, checkout recalculation, and PostgreSQL order creation. Two defects discovered during live & database verification were fixed:
1. **`create_order()` idempotency column mismatch (`202612100002_fix_create_order_idempotency_columns.sql`):** `202612100001_shipping_zones_and_rules.sql` inadvertently referenced `request_hash` and omitted `actor_type` when inserting into `public.checkout_idempotency`, which broke `create_order()` in PostgreSQL tests. Restored `actor_type`, `actor_key`, `request_fingerprint`, and `set search_path = public, extensions` while keeping Phase F4 shipping enforcement.
2. **`AdminNav` active link text contrast (`src/components/admin/admin-nav.tsx`):** Unlayered `a { color: inherit; }` in `globals.css` overrode Tailwind's `text-[#f7dfa4]` on the active sidebar `<Link>`, rendering dark text on `#0b2038`. Wrapped the label in a `<span>` with `text-[#f7dfa4]`.

---

## 2. Functionality Status Matrix

| Area | Feature | Status | Notes |
| --- | --- | --- | --- |
| **Admin Shipping** | Shipping zones & serviceable PIN codes / prefixes | **PASS** | `public.shipping_zones` + `/admin/shipping` CRUD |
| **Admin Shipping** | State-based delivery rules | **PASS** | Multi-state checkboxes + case-insensitive matching |
| **Admin Shipping** | Flat-rate & weight-based shipping charges | **PASS** | `flat` and `weight_based` (base weight/charge + additional slab) |
| **Admin Shipping** | Free-shipping thresholds & minimum order rules | **PASS** | Per-zone override or store-wide fallback |
| **Admin Shipping** | Estimated delivery duration | **PASS** | Per-zone `estimated_days` or `store_settings.default_estimated_days` |
| **Admin Shipping** | Create, edit, activate, deactivate, delete rules | **PASS** | Verified live on `/admin/shipping` + storefront reflection |
| **Customer** | Product page PIN-code availability checker | **PASS** | `/api/shipping/check` -> `check_shipping_serviceability` |
| **Customer** | Delivery availability & estimated delivery info | **PASS** | Displays zone name, estimated days, base rate, free-shipping threshold |
| **Customer** | Cart page shipping estimation & persisted PIN | **PASS** | Persisted in `vasudhaiva-cart-v1` (`postalCode`) |
| **Customer** | Free-shipping progress indicator | **PASS** | Progress bar + remaining amount or qualified notice |
| **Customer** | Automatic shipping calculation at checkout | **PASS** | Syncs with PIN/state, quantity, and coupon changes |
| **Customer** | Delivery address validation & non-serviceable blocking | **PASS** | Blocks checkout submit & shows clear zone/PIN message |
| **Backend** | Server-authoritative `quote_cart` & `create_order` | **PASS** | Shared `_compute_cart_pricing` + `_resolve_shipping_rule` |
| **Backend** | Prevent shipping manipulation & non-serviceable orders | **PASS** | `SHIPPING_NOT_SERVICEABLE` / `SHIPPING_MIN_ORDER_NOT_MET` in `create_order` |
| **External** | Live Razorpay checkout & courier API integration | **BLOCKED** | Intentionally unconfigured per Phase F4 restrictions |

---

## 3. Sample Development Shipping Rules (`wsxlrjqxtbrvhzwothlr`)

Clearly labelled sample development rules configured for manual testing (isolated from production):
1. **Restricted Test PINs (Sample Dev)** — `block`, Priority `1`, PIN prefixes `799`, Exact PINs `744101, 194101`
2. **Delhi NCR (Sample Dev - Flat)** — `allow`, Priority `10`, States `Delhi`, PIN prefixes `110, 201, 122`, Flat ₹49, Free shipping ≥ ₹499, Est. `2–3 business days (est.)`
3. **Maharashtra & Gujarat (Sample Dev - Weight)** — `allow`, Priority `20`, States `Maharashtra, Gujarat`, PIN prefixes `400, 411, 380`, Weight-based ₹59 up to 100g + ₹25 per 100g, Free shipping ≥ ₹699, Min order ₹149, Est. `3–5 business days (est.)`
4. **Pan-India Metro & Major States (Sample Dev)** — `allow`, Priority `50`, 20 states/UTs, Flat ₹79, Free shipping ≥ ₹799, Est. `4–7 business days (est.)`

All 13 existing sample development products remain preserved.

---

## 4. Files Changed & Migrations

- **Migrations:**
  - `supabase/migrations/202612100001_shipping_zones_and_rules.sql`
  - `supabase/migrations/202612100002_fix_create_order_idempotency_columns.sql`
- **Backend & Validation:**
  - `src/lib/commerce/shipping.ts`, `src/lib/commerce/quote.ts`, `src/app/api/shipping/check/route.ts`, `src/app/api/checkout/route.ts`
  - `src/lib/admin/validation.ts`, `src/lib/validation/checkout.ts`, `src/lib/types.ts`, `src/app/admin/actions.ts`
- **UI & Admin:**
  - `src/app/admin/shipping/page.tsx`, `src/app/admin/settings/page.tsx`, `src/components/admin/admin-nav.tsx`
  - `src/components/catalogue/product-purchase-panel.tsx`, `src/components/cart/cart-view.tsx`, `src/components/cart/cart-drawer.tsx`, `src/components/checkout/checkout-form.tsx`, `src/store/cart-store.ts`
- **Tests:**
  - `src/lib/__tests__/phase-f4-shipping.test.ts`, `e2e/phase-f4-shipping.spec.ts`
