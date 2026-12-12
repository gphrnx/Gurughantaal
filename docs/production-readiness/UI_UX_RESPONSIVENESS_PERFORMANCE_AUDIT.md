# Phase F11 — Complete UI/UX, Mobile Responsiveness & Performance Audit

**Audit Date:** 2026-12-12  
**Target Environment:** `http://127.0.0.1:3002` (fresh Next.js 16.5.0 production build connected to Supabase project `wsxlrjqxtbrvhzwothlr`)  
**Phase Status:** **PASS**

---

## 1. Executive Summary

Phase F11 audited the Gurughantaal / Vasudhaiva storefront, product/fragrance views, cart, checkout, customer account, order tracking, and admin dashboard against modern web standards, visual consistency, mobile responsiveness (Pixel 7 / 360px–412px), Core Web Vitals performance, and WCAG accessibility.

All verified improvements were implemented without altering working business logic or weakening any existing test assertions.

---

## 2. Issues Found & Fixed

### 2.1 Visual Consistency & Layout
1. **Product Gallery Aspect & Padding (`src/components/catalogue/product-gallery.tsx`)**
   - *Finding:* The primary gallery frame used `aspect-[4/3]` with double padding (`p-4 sm:p-6` on both the outer `<button>` and inner `<CatalogueImage>`), leaving excessive vertical whitespace around `2.3:1` landscape fragrance/product artwork.
   - *Fix:* Updated the gallery container to `aspect-[16/10]` with single outer padding (`p-3 sm:p-5`) and removed duplicate inner image padding, improving above-the-fold balance on desktop and mobile.
2. **Hero Artwork Caption Legibility (`src/app/(store)/page.tsx`)**
   - *Finding:* `"Illustrative brand artwork"` overlapped the bright golden corner frame of the hero artwork on mobile (`412px`) and desktop (`1280px`).
   - *Fix:* Added a subtle dark pill backdrop (`rounded-full bg-[#061322]/78 px-2.5 py-0.5 backdrop-blur-sm`) for crisp contrast without colliding with the corner ornament.

### 2.2 Mobile Responsiveness & Touch Ergonomics
1. **Cart Page Touch Targets (`src/components/cart/cart-view.tsx`)**
   - *Finding:* Quantity `-`/`+` and item remove buttons in `CartView` were `32px` (`h-8 w-8`) without expanded hit areas, unlike `CartDrawer` (`h-9 w-9` with `after:-inset-1`).
   - *Fix:* Upgraded `CartView` quantity and remove controls to `h-9 w-9 touch-manipulation` with `after:absolute after:-inset-1` expanded touch targets.
2. **Footer Link Tap Targets (`src/components/layout/footer.tsx`)**
   - *Finding:* Footer navigation links rendered at `24px` line height (`leading-6`), making vertical tap spacing tight on mobile.
   - *Fix:* Added `min-h-[32px] py-1` and `items-center` to `FooterLink` while tightening list spacing (`space-y-0.5`).
3. **Horizontal Overflow Verification**
   - Verified `0px` horizontal overflow (`scrollWidth <= innerWidth`) across `360px`, `390px`, `412px` (Pixel 7), `768px`, `1024px`, `1280px`, and `1440px` on all storefront, policy, checkout, order, and admin routes.

### 2.3 Performance & Modern Web Standards
1. **Removed `motion/react` from Storefront Scroll Reveals (`src/components/ui/reveal.tsx`)**
   - *Finding:* `Reveal` imported `motion/react` solely for an entrance opacity/translateY animation, adding client-side animation runtime overhead to `/`, `/fragrances`, `/about`, `/why-vasudhaiva`, and `/products/[slug]`.
   - *Fix:* Replaced `motion.div` with a lightweight `IntersectionObserver` + CSS transition implementation with `motion-reduce:` support.
2. **LCP Image Priority & Next.js 16 `preload` (`src/app/(store)/page.tsx`, `src/app/(store)/fragrances/page.tsx`, `src/components/catalogue/product-gallery.tsx`, `src/components/brand/logo.tsx`, `src/components/catalogue/fragrance-card.tsx`)**
   - *Finding:* Deprecated `priority` was applied simultaneously to the header logo, hero image, and the first 4–5 below-the-fold cards, causing network contention with the LCP image.
   - *Fix:* Applied `preload` + `fetchPriority="high"` strictly to the single above-the-fold LCP candidate (`hero-sage-earth.webp` on `/` and `/fragrances`, and primary product image in `ProductGallery`), removed `priority` from below-the-fold grid cards, and switched `BrandLogo` / `FragranceCard` eager props to `loading={priority ? "eager" : undefined}`.
3. **Font Preload & Weight Optimization (`src/app/layout.tsx`)**
   - *Finding:* Secondary Devanagari fonts (`Noto_Sans_Devanagari`, `Noto_Serif_Devanagari`) loaded 4 weights (`400`–`700`) with default `preload: true`.
   - *Fix:* Trimmed secondary Devanagari font weights to `["400", "600"]` and set `preload: false` so primary Latin fonts are prioritized.
4. **Public Route Auth Fast-Path (`src/proxy.ts`)**
   - *Finding:* `proxy.ts` executed `supabase.auth.getUser()` on every matched page request, including anonymous visits to public storefront routes.
   - *Fix:* Short-circuited when `!isProtected && !hasSupabaseCookie`, avoiding an unnecessary auth round-trip on public pages.
5. **JS Modernization (`tsconfig.json`, `catalogue.ts`, `wishlist/page.tsx`, `admin/*`, `api/orders/[orderNumber]/route.ts`)**
   - Replaced 7 `[...arr].sort(...)` / `.slice().sort(...)` calls with ES2023 `.toSorted(...)` and bumped `tsconfig.json` `target` to `ES2023`.

### 2.4 Accessibility & Production Readiness
1. **Native `<dialog>` Migration (`src/components/ui/overlay-panel.tsx`, `src/app/globals.css`)**
   - *Finding:* `OverlayPanel` used a custom `<div role="dialog">` with manual `Tab` trapping, a `40ms` `setTimeout` focus hack, inline `<style>` injection, and `document.body.style.overflow = "hidden"` (which causes horizontal layout shift when the scrollbar disappears).
   - *Fix:* Migrated `OverlayPanel` to a native `<dialog>` using `showModal()`, `onCancel`, and backdrop click handling, moved keyframes to `globals.css`, and replaced `body` overflow mutation with `overscroll-behavior: contain` on `dialog.overlay-dialog:modal` and `dialog.overlay-dialog::backdrop`.
2. **IME Composition Safety (`src/components/cart/coupon-panel.tsx`)**
   - *Finding:* Coupon Enter-to-submit listened to `onKeyDown` without checking `event.nativeEvent.isComposing || event.keyCode === 229`.
   - *Fix:* Added IME composition gating before calling `handleApply()`.
3. **WCAG AA Contrast Fixes (`src/components/layout/footer.tsx`, `src/components/catalogue/fragrance-card.tsx`, `src/components/cart/cart-view.tsx`)**
   - Darkened muted text on light parchment cards from `#7d7260` / `#7b745f` to `#665c4d`, and raised footer copyright/payment-notice opacity on `#061322` from `/38`–`/48` to `/68`–`/72`.
4. **Database-Backed Health Check (`src/app/api/health/route.ts`)**
   - Updated `/api/health` to verify actual Supabase connectivity with a 3-second timeout and return HTTP `503` when unreachable.

---

## 3. Verification Results

- **`npm run lint`:** **PASS** (0 errors, 0 warnings)
- **`npm run typecheck`:** **PASS** (0 errors)
- **`npm test -- --run`:** **PASS** — 16 test files, **107/107 tests passed**
- **`npm run build`:** **PASS** — 56/56 static/dynamic routes compiled
- **Playwright Full Suite (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:3002 npx playwright test --workers=1`):** **PASS** — **84 passed, 12 skipped, 0 failed** (Desktop Chromium & Mobile Pixel 7).
  - *Skipped tests (12):* Existing `e2e/phase-f1-catalogue.spec.ts` fixture-only tests (8 across desktop/mobile, skipped when live Supabase DB is active) and mobile-skipped desktop-only checkout/admin tests in `e2e/phase-f5-checkout.spec.ts` / `e2e/phase-f9-admin.spec.ts` (4).
- **Before/After Screenshots:** Captured in `scratch/f11-before/` and `scratch/f11-after/` across desktop (`1280×720`) and Pixel 7 (`412×915`), confirming `0` console errors, `0` page errors, `0` broken images, and `0` horizontal overflow.

---

## 4. Remaining Recommendations

1. **Per-Request CSP Nonces (`next.config.ts` / `src/proxy.ts`):** Replace `'unsafe-inline'` in `script-src` with per-request cryptographic nonces when moving to production.
2. **Asset Cleanup (`public/assets/`):** Deduplicate `hero-sage-earth@2x.webp` (currently identical 195 KB copy of `hero-sage-earth.webp`) and prefer `vasudhaiva-logo.webp` (55 KB) over `vasudhaiva-logo.png` (384 KB) where raster PNG is not required.
3. **Lightroom/Zoom Modal in `ProductGallery`:** Consider migrating the secondary fullscreen zoom modal in `ProductGallery` to `<dialog>` (`showModal()`) as well so it shares native top-layer/overscroll behavior with `OverlayPanel`.
