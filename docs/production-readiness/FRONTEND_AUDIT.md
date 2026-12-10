# Gurughantaal / Vasudhaiva — Frontend & E-Commerce Functionality Audit

**Audit Date:** 2026-12-10  
**Target Environment:** `http://localhost:3001` (Next.js 16.5.0 Turbopack)  
**Scope:** Independent code + runtime + browser audit of the storefront, purchase lifecycle, configuration dependencies, and existing test coverage. No application code was modified during this audit.

---

## 1. Executive Summary

**Verdict:** Gurughantaal / Vasudhaiva is **a substantially implemented e-commerce storefront blocked primarily by missing environment configuration and unpopulated/draft catalogue data, combined with a handful of real frontend code defects and UX/integration gaps.**

It is **not** merely a static brochure site: the codebase already contains a full variant-aware `ProductPurchasePanel`, `AddToCartButton`, Zustand-persisted `CartDrawer` and `CartView`, server-authoritative `/api/cart/quote`, `/api/checkout` (with idempotency and inventory reservation RPCs), Razorpay modal + signature verification, `OrderView`, `TrackOrderForm`, `WishlistButton`, `ContactForm`, and an `/admin` suite.

However, in the running application at `http://localhost:3001`, **every single customer purchase control is hidden** and the storefront behaves like an enquiry-only preview because:
1. **`.env.local` / `.env` is absent**, so `supabaseConfigured` in `src/lib/env.ts` evaluates to `false`.
2. When `supabaseConfigured` is `false`, `src/lib/catalogue.ts` switches into **static preview fallback mode** (`previewCatalogue()` / `previewProduct()`), returning 13 `FragranceView` items with `isPreview: true`, `variants: []`, `pricePaise: null`, `mrpPaise: null`, `productType: null`, and **`images: []`**.
3. Even if Supabase *were* connected and `supabase/seed/seed.sql` was executed, `seed.sql` creates all 13 `products` with `status = 'draft'`, `product_type = null`, and **zero** `product_variants` or `product_images` rows.
4. **`previewProduct()` in `src/lib/catalogue.ts` has a code defect (`images: []`)**: `ProductGallery` (`src/components/catalogue/product-gallery.tsx`) returns `null` when `images` is empty, causing the **large blank image area** on `/products/kasturi` and all other preview product pages.

---

## 2. Actual Current Storefront Status (`/api/health` & Runtime)

Live check of `GET http://localhost:3001/api/health`:
```json
{
  "app": "ok",
  "database": "not_configured",
  "payments": "not_configured",
  "email": "not_configured"
}
```

- **Supabase connection:** Not connected (`.env.local` and `.env` do not exist; `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are unset).
- **Frontend mode:** Running in static preview fallback mode (`isPreviewMode() === true` in `src/lib/catalogue.ts`).
- **Fragrance cards origin:** Static `fragranceSeed` array in `src/lib/fragrances.ts` (13 fragrances).
- **Products, variants, prices, inventory:** None exist at runtime (`variants: []`, `pricePaise: null`, `inStock: false`).
- **Razorpay dependency:** `razorpayConfigured` is `false`. **Important:** Razorpay is *not* required for product prices, variants, Add to Cart, Cart Drawer, Cart Page, or `/api/cart/quote` to function. It only gates `POST /api/checkout` and the `"Pay Securely"` submit button on `/checkout`.

---

## 3. Root-Cause Analysis of All Observed Issues

### 3.1 Missing Purchase Controls, Prices, Variants, Quantity Selector, Add to Cart, and Buy Now
- **Files:** `src/lib/env.ts` (`supabaseConfigured`), `src/lib/catalogue.ts` (`previewProduct`), `src/components/catalogue/product-purchase-panel.tsx` (lines 87–101), `src/components/catalogue/fragrance-card.tsx` (lines 76–95).
- **Exact Cause:**
  1. Because `supabaseConfigured` is `false`, `getProductBySlug("kasturi")` returns `previewProduct(0)` with `variants: []`.
  2. In `ProductPurchasePanel`, `const variant = product.variants[0]` is `undefined`. Line 87 checks `if (!variant)` and short-circuits to rendering the `"Product details are being finalised"` card instead of price, variant selector, quantity selector, `Add to Cart`, `Buy Now`, and PIN-code checker.
  3. Similarly, in `FragranceCard`, `const firstVariant = currentProduct?.variants[0]` is `undefined`, so it renders `"Format to be announced"` and `"View Details"` instead of price and `AddToCartButton`.
- **Classification:** Configuration + catalogue data dependency (`supabaseConfigured === false` and `seed.sql` creates draft products with no variants). The purchase UI components **already exist** in `ProductPurchasePanel` and `AddToCartButton`.

### 3.2 Large Blank Image Area on `/products/kasturi`
- **Files:** `src/lib/catalogue.ts` (line 104), `src/app/(store)/products/[slug]/page.tsx` (line 135), `src/components/catalogue/product-gallery.tsx` (line 41).
- **Exact Cause (Code Defect):**
  - `previewProduct()` sets `image: fragrance.image` (e.g. `/assets/products/kasturi.webp`), **but sets `images: []`** (empty array).
  - `ProductPage` passes `images={product.images}` to `<ProductGallery />`.
  - `ProductGallery` evaluates `const activeImage = images[active] ?? images[0];` which is `undefined`, and line 41 executes `if (!activeImage) return null;`.
  - Note: `mapProduct()` (database mode, line 155) already has a fallback `images.length ? images : [{ id: "primary", url: primary, ... }]`, whereas `previewProduct()` omitted it.
  - Browser verification confirmed `/products/kasturi` has `galleryExists: 0` (the left column is completely empty). The image asset `/assets/products/kasturi.webp` itself exists in `public/assets/products/` and loads fine on `/fragrances`.

### 3.3 "Product details are being finalised" & "Enquire About This Fragrance" → `/contact`
- **Files:** `src/components/catalogue/product-purchase-panel.tsx` (lines 87–101), `src/app/(store)/contact/page.tsx`, `src/components/forms/contact-form.tsx`.
- **Exact Cause:**
  - `ProductPurchasePanel` renders `"Product details are being finalised"` and `<a href="/contact">Enquire About This Fragrance</a>` whenever `variants.length === 0`.
  - **Code/UX Defect:** The link is a plain `/contact` URL with **no query parameter** (e.g. `?enquiry=product&fragrance=kasturi`), and `ContactPage` / `ContactForm` do not read `searchParams` to prefill the fragrance name or enquiry context. Even though `ContactForm` accepts `defaultEnquiryType` and `defaultMessage` props, `ContactPage` renders `<ContactForm />` with no props.

### 3.4 Contact Page Placeholders & Dropdown Height Mismatch
- **Files:** `src/lib/env.ts` (lines 87–91), `src/app/(store)/contact/page.tsx` (lines 16–41, 120–122), `src/components/forms/contact-form.tsx` (lines 138–171), `src/app/globals.css` (lines 462–474).
- **Exact Causes:**
  1. **Unconfigured business info:** `business.phone`, `business.email`, `business.bulkEmail`, `business.address`, `business.hours` read `NEXT_PUBLIC_CONTACT_PHONE`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_BULK_EMAIL`, `NEXT_PUBLIC_BUSINESS_ADDRESS`, `NEXT_PUBLIC_BUSINESS_HOURS`, all of which are unset. `ContactPage` intentionally renders `"Contact number being verified"`, `"Customer care email being verified"`, `"Business address being verified"`, and `"Support hours will be published once confirmed by the business."`
  2. **Dropdown height mismatch (Code Defect):** `.field` in `src/app/globals.css` sets `min-height: 46px` (not `height: 46px`). Browser measurement at 1440px confirmed `#contact-phone` (`<input>`) has a rendered height of `48.375px`, whereas `#contact-type` (`<select>`) has a rendered height of `46.375px` (a `2px` misalignment).
  3. **Form submission without Supabase:** `POST /api/contact` returns HTTP `503` (`"Our enquiry service is not configured yet..."`) when `supabaseConfigured` is `false`.

### 3.5 Admin Page Reporting Store Database Not Configured
- **File:** `src/app/admin/layout.tsx` (lines 18–25, 95–96).
- **Exact Cause:** `AdminLayout` checks `if (!supabaseConfigured || !context)` and renders `<AdminGate configured={supabaseConfigured} ... />`, which displays `"The store database is not configured in this environment. Admin tools require Supabase credentials and an assigned admin role."` This is intentional gating when `.env.local` is missing.

---

## 4. Fragrance vs. Product Architecture

- **Schema:** `fragrances` (1:N) → `products` (1:N) → `product_variants` and `product_images`, plus `categories` (N:1 on `products`).
- **Current Storefront:**
  - `Our Fragrances` (`/fragrances`) is currently a **static fallback fragrance discovery grid** in preview mode, and a **hybrid** in database mode (one `FragranceCard` per `fragrance`, displaying only `fragrance.products[0]` and `variants[0]`).
  - **Gap:** If a fragrance (e.g. Kasturi) is offered in both `agarbatti` and `dhupbatti` formats (two `products` rows linked to one `fragrances` row), `FragranceCard` only surfaces `fragrance.products[0]`, and there is **no `/fragrances/[slug]` route** nor sibling-product switcher on `/products/[slug]` to navigate between formats of the same fragrance.
  - **Card Add-to-Cart Gap:** Both `FragranceCard` and `ProductCard` render `AddToCartButton` for `variants[0]` even when `variants.length > 1`, rather than showing `"Select Options"` / `"View Product"` for multi-variant products.

---

## 5. Existing Implementation Status (Do Not Rebuild)

The following are **already implemented** and should be configured/fixed rather than rebuilt from scratch:
- `ProductPurchasePanel` (`src/components/catalogue/product-purchase-panel.tsx`): Price, MRP, discount %, pack-size variant selector, stock-aware quantity selector (`1..variant.availableStock`), `Add to Cart`, `Buy Now`, and PIN-code serviceability check (`/api/shipping/check`).
- `AddToCartButton` (`src/components/cart/add-to-cart-button.tsx`): Stock/price guards, Zustand `addItem`, toast feedback, auto-opens `CartDrawer`.
- `useCartStore` (`src/store/cart-store.ts`): `localStorage` persistence (`vasudhaiva-cart-v1`), variant merging, maxQuantity clamping, hydration tracking.
- `CartDrawer` (`src/components/cart/cart-drawer.tsx`) & `CartView` (`src/components/cart/cart-view.tsx`): Item list, quantity +/-, remove, clear, live server-side `/api/cart/quote` integration (subtotal, coupon discount, shipping, included tax, total).
- `CheckoutForm` (`src/components/checkout/checkout-form.tsx`): React Hook Form + Zod validation, `/api/cart/quote`, idempotency key, guest session, `POST /api/checkout`, Razorpay modal + `/api/payments/razorpay/verify`, `QUOTE_CHANGED` handling.
- `OrderView` (`src/components/orders/order-view.tsx`) & `TrackOrderForm` (`src/components/orders/track-order-form.tsx`): Guest token + authenticated order viewing, reconciliation status display, retry payment, shipment timeline.
- `Admin` suite (`src/app/admin/**`): Full CRUD for products, variants, images, categories, inventory, orders, coupons, customers, enquiries, and settings.

---

## 6. Browser Verification Summary (`http://localhost:3001`)

Verified via headless Chromium across `360px`, `390px`, `768px`, `1024px`, and `1440px`:
- **Horizontal overflow:** `0` across all 5 viewports on `/`, `/fragrances`, `/products/kasturi`, `/contact`, and `/cart`.
- **Console errors / Page errors / Failed network requests:** `0` across all 16 tested routes.
- **HTTP Statuses:** All 16 tested routes returned `200` (with `/account` redirecting cleanly to `/login?next=/account`).
- **Defects observed in DOM:**
  - `/fragrances`: 13 cards, 13 `"Format to be announced"`, 13 `"View Details"`, 0 `"Add to Cart"`.
  - `/products/kasturi`: `galleryExists: 0` (blank image area), `"Product details are being finalised"`, `"Enquire About This Fragrance"` → `/contact`.
  - `/contact`: `#contact-phone` height `48.375px` vs `#contact-type` height `46.375px`; all 4 business contact placeholders shown.
  - `/admin`: `"The store database is not configured in this environment."`

---

## 7. Review of Previous Playwright Tests (25 Tests)

Inspection of `e2e/smoke.spec.ts` (17 tests) and `e2e/responsive-seo-security.spec.ts` (8 tests) confirms:
- **What they test:** HTTP `< 400` status, static `<h1>` text, 404 page, empty `/checkout` heading, `/admin` gate text, horizontal overflow at 5 viewports, SEO `robots.txt`/`sitemap.xml`, `<img>` `alt` attributes, and `401`/`404`/`503` on protected APIs.
- **What they DO NOT test:** `/products/[slug]` (including `/products/kasturi`), image gallery visibility, price rendering, variant selection, quantity controls, Add to Cart, Cart persistence, Cart quantity/coupon updates, Checkout form submission, Order confirmation, or Admin dashboard/CRUD.
- **Conclusion:** The 25 passing Playwright tests only verify shell rendering and static/preview fallbacks — they do not validate e-commerce purchasing behavior.
