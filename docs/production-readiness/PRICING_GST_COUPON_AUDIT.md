# Gurughantaal (Vasudhaiva) — Phase F3: Pricing, GST & Coupon Audit

**Date:** 2026-12-10  
**Environment Verified:** `http://localhost:3001` (Next.js 16.5.0 + Supabase `wsxlrjqxtbrvhzwothlr`)  
**Scope:** Storefront pricing consistency, server-authoritative `quote_cart` / `create_order`, GST-inclusive calculation, admin coupon management, customer cart/checkout coupon UX, and Playwright/Vitest verification.

---

## 1. Status Summary by Functionality

| Area | Functionality | Status | Notes |
|---|---|---|---|
| Pricing & MRP | MRP, selling price, discount %, and subtotal consistency across `/`, `/fragrances`, `/products/[slug]`, cart drawer, `/cart`, `/checkout` | **PASS** | Verified with 13 sample dev products (`₹149` / `MRP ₹199` / `25% off`; `₹279` / `MRP ₹349`). |
| Pricing & Security | Server-authoritative pricing via `quote_cart` & `create_order` (`_compute_cart_pricing`) | **PASS** | `cartInputSchema` strips client prices; DB RPCs read `product_variants.price_paise` directly. |
| Currency Precision | Fractional paise formatting for discounts, GST, and totals | **PASS** | Fixed `formatINR` to display 2 decimals when `paise % 100 !== 0` (e.g., `−₹29.80`, `₹28.74`, `₹268.20`). |
| GST-Inclusive Tax | Post-discount GST-inclusive extraction & no duplicate tax charges | **PASS** | `round((line_subtotal - item_discount) * tax_rate_bps / (10000 + tax_rate_bps))`; `total = subtotal - discount + shipping`. |
| GST Split | Intrastate CGST/SGST vs. Interstate IGST breakdown | **PARTIAL** | `store_settings.gstin` is `null` and no seller state code is configured; statutory CGST/SGST/IGST split is deferred until merchant GSTIN/tax registration is configured (production GST rates not assumed). |
| Admin Coupons | Create, edit, activate, deactivate, delete, scope & validation | **PASS** | Fixed React `<form key={editing?.id ?? "new"}>` remount bug on edit and `max_discount_paise = 0` check constraint error. |
| Customer Coupons | Apply/Remove buttons, validation errors, recalculation, navigation/refresh persistence | **PASS** | Persisted `couponCode` in `useCartStore` (`vasudhaiva-cart-v1`); added shared `CouponPanel` and `fetchServerCartQuote`. |
| Live Checkout Payment | End-to-end Razorpay payment completion with coupon redemption | **BLOCKED** | Intentionally blocked in this phase because Razorpay is unconfigured (`razorpayConfigured === false`); `create_order` & `coupon_redemptions` verified in SQL/unit tests. |

---

## 2. Root Causes Identified & Fixed

1. **Missing Apply/Remove Coupon Controls & Keystroke Request Spam (`cart-view.tsx`, `checkout-form.tsx`)**
   - **Root Cause:** Both `CartView` and `CheckoutForm` bound raw `<input>` state directly to `/api/cart/quote` without Apply or Remove buttons, firing quote requests on partial keystrokes and flashing `COUPON_INVALID` errors while typing.
   - **Fix:** Created `src/components/cart/coupon-panel.tsx` with explicit **Apply** (Enter or button click) and **Remove** buttons, clear validation alerts, and a green savings confirmation banner.
2. **Coupon Lost on Navigation & Page Refresh (`cart-store.ts`, `cart-view.tsx`, `checkout-form.tsx`)**
   - **Root Cause:** `coupon` was stored in local component `useState("")` instead of persisted Zustand state, so navigating between `/cart` and `/checkout` or refreshing the page dropped the coupon.
   - **Fix:** Added `couponCode`, `setCouponCode`, and `clearCoupon` to `useCartStore` (`vasudhaiva-cart-v1` `localStorage` persistence) and cleared `couponCode` on `clear()`.
3. **Cart Totals Wiped When Coupon Fails Validation (`cart-view.tsx`, `checkout-form.tsx`)**
   - **Root Cause:** A `422 COUPON_*` response set `quote` to `null`, causing `Shipping` and `GST (included)` to revert to `"At checkout"` / `"—"` instead of displaying server-authoritative un-discounted totals.
   - **Fix:** Created `src/lib/commerce/quote-client.ts` (`fetchServerCartQuote`), which automatically re-quotes with `couponCode: null` when a coupon fails `422` validation so `Subtotal`, `Shipping`, `GST (included)`, and `Total` remain accurate.
4. **Silent Rounding of Fractional Paise in Totals (`src/lib/utils.ts`)**
   - **Root Cause:** `formatINR(paise)` defaulted `maximumFractionDigits: 0`, rounding fractional coupon discounts, GST, and totals (e.g., `−₹29.80` → `−₹30`, `₹268.20` → `₹268`).
   - **Fix:** Updated `formatINR` so `paise % 100 !== 0` automatically formats 2 decimal places unless `options.showDecimals === false`.
5. **Admin Coupon Edit Form Not Populating (`src/app/admin/coupons/page.tsx`)**
   - **Root Cause:** The uncontrolled `<form action={saveCouponAction}>` lacked a `key`, so Next.js soft-navigation to `/admin/coupons?edit=<id>` did not remount inputs with `defaultValue`.
   - **Fix:** Added `key={editing?.id ?? "new"}` to the coupon form.
6. **Admin Coupon `max_discount_paise = 0` DB Constraint Failure (`src/app/admin/actions.ts`, `src/app/admin/coupons/page.tsx`)**
   - **Root Cause:** Entering `0` in `Max discount (₹)` passed `0` to PostgreSQL, violating `coupons_max_discount_positive` (`max_discount_paise is null or max_discount_paise > 0`) and returning a generic `save_failed` error.
   - **Fix:** Rejected `maxDiscount <= 0` in `saveCouponAction` with `invalid_max_discount`, updated the input `min="0.01"`, and added audit logging to `toggleCouponAction`.
7. **Playwright Fixture Suite Failing Against Live Dev Server (`e2e/phase-f1-catalogue.spec.ts`)**
   - **Root Cause:** `e2e/phase-f1-catalogue.spec.ts` asserts fixture-only slugs (`rudraksha-scented` multi-variant, `ved-masala` preview, `draft-sandalwood` 404) when `npx playwright test` is run against live `http://localhost:3001`.
   - **Fix:** Gated `e2e/phase-f1-catalogue.spec.ts` with `test.skip(process.env.VASUDHAIVA_TEST_FIXTURES !== "1", ...)` so live-server Playwright runs cleanly while fixture-mode runs remain intact.

---

## 3. Files Modified & Created

- Updated `src/lib/utils.ts` (`formatINR` fractional paise precision)
- Updated `src/store/cart-store.ts` (`couponCode`, `setCouponCode`, `clearCoupon`, `clear`)
- Created `src/lib/commerce/quote-client.ts` (`fetchServerCartQuote`)
- Created `src/components/cart/coupon-panel.tsx` (`CouponPanel`)
- Updated `src/components/cart/cart-view.tsx` (MRP strikethrough, `CouponPanel`, `GST (included)`, `Coupon discount (CODE)`)
- Updated `src/components/checkout/checkout-form.tsx` (`CouponPanel`, `customerEmail` on blur for per-customer limit checks, `GST (included)`, submit guard on coupon error)
- Updated `src/components/cart/cart-drawer.tsx` (MRP strikethrough, applied coupon notice)
- Updated `src/app/admin/coupons/page.tsx` (`key={editing?.id ?? "new"}`, `min="0.01"`, error copy)
- Updated `src/app/admin/actions.ts` (`maxDiscount <= 0` validation, `toggleCouponAction` audit log)
- Updated `e2e/phase-f1-catalogue.spec.ts` (fixture env gate)
- Created `src/lib/__tests__/phase-f3-pricing-coupons.test.tsx` (6 regression unit/component tests)
- Created `e2e/phase-f3-pricing-coupons.spec.ts` (desktop & mobile live verification on `localhost:3001`)

---

## 4. Verification Results

- `npm run lint` (`eslint .`) — **PASS** (0 errors, 0 warnings)
- `npm run typecheck` (`tsc --noEmit`) — **PASS** (0 errors)
- `npm test -- --run` (`vitest run`) — **PASS** (11 test files, 83/83 tests passed, including 6 new Phase F3 tests)
- `npm run build` (`next build`) — **PASS** (54/54 routes built)
- `PLAYWRIGHT_BASE_URL=http://localhost:3001 npx playwright test` — **PASS** (52 passed, 8 fixture-gated skipped across `chromium` and `mobile`)
  - Verified live on `http://localhost:3001` with the 13 sample dev products preserved and temporary test coupons cleaned up after the run.
  - Verified desktop (`Desktop Chrome`) and mobile (`Pixel 7`) layouts with zero horizontal overflow.

---

## 5. Remaining Blockers

1. **Razorpay & Resend Unconfigured:** Intentional for Phase F3; live payment capture and order confirmation emails remain deferred until merchant credentials are provided.
2. **Statutory GSTIN / State-of-Origin Split:** `store_settings.gstin` is `null`; CGST/SGST vs. IGST split on invoices/receipts awaits merchant GST registration details.
