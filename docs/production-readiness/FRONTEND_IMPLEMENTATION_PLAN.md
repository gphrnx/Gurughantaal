# Frontend Implementation & Configuration Plan

This plan separates **code fixes**, **configuration/data setup**, and **test coverage** in priority order.

---

## Phase A — P0 Code Fixes (Immediate, Zero External Dependencies)

1. **Fix blank product image in preview mode (`src/lib/catalogue.ts`)**
   - In `previewProduct()` (line 104), populate `images` with the primary fragrance image instead of `[]`:
     ```ts
     images: [{ id: `preview-${fragrance.slug}`, url: fragrance.image, alt: `${fragrance.englishName} incense`, width: null, height: null }]
     ```
   - Verify `/products/kasturi` and all 13 preview pages render `ProductGallery` with zoom.

2. **Preserve fragrance context on `"Enquire About This Fragrance"` (`src/components/catalogue/product-purchase-panel.tsx`, `src/app/(store)/contact/page.tsx`)**
   - Change `<a href="/contact">` in `ProductPurchasePanel` to:
     `/contact?type=product&fragrance=${encodeURIComponent(product.englishName)}`
   - In `ContactPage`, accept `searchParams`, validate `type` against `enquiryTypes`, and pass `defaultEnquiryType` and `defaultMessage` (e.g., `"I would like to enquire about ${fragrance}."`) to `<ContactForm />`.

---

## Phase B — P0 Environment & Catalogue Configuration (Owner / Ops)

1. **Configure Supabase in `.env.local` (never commit secrets)**
   - Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET=product-images`.
   - Apply all migrations in `supabase/migrations/` and run `supabase/seed/seed.sql`.
   - Create an admin user and assign `admin` role in `public.user_roles`.
   - Verify `/api/health` reports `"database": "configured"` and `/admin` unlocks.

2. **Configure real catalogue data via `/admin` (never fabricate prices/stock)**
   - For each real product to sell: set `product_type` (`agarbatti` or `dhupbatti`), `category_id`, `description`, `product_images`, and at least one active `product_variants` row (`pack_label`, `price_paise > 0`, `mrp_paise`, `stock_available`, `sku`).
   - Change `status` from `draft` to `published`.
   - Once published, `ProductPurchasePanel`, `AddToCartButton`, `CartDrawer`, `CartView`, and `/api/cart/quote` become immediately functional **even while Razorpay remains unconfigured**.

---

## Phase C — P1 Frontend & UX Enhancements

1. **Multi-variant card behavior (`src/components/catalogue/fragrance-card.tsx`)**
   - In `FragranceCard` and `ProductCard`, when `currentProduct.variants.length > 1`, render a `"Select Options"` link to `/products/${currentProduct.slug}` instead of silently adding `variants[0]`.

2. **Multi-product per fragrance navigation (`src/app/(store)/products/[slug]/page.tsx`)**
   - When a fragrance has multiple published products (e.g. Agarbatti and Dhupbatti), render a format switcher on `/products/[slug]` linking between sibling products of the same `fragranceSlug` (or add `/fragrances/[slug]` as a discovery hub).

3. **Cart & Checkout UX polish**
   - Add explicit `"Apply"` and `"Remove"` buttons for the coupon input in `CartView` and `CheckoutForm` instead of firing `/api/cart/quote` on every keystroke.
   - Pass authenticated user's saved addresses and profile (`name`, `email`, `phone`) from `src/app/(store)/checkout/page.tsx` into `CheckoutForm` so logged-in customers can select a saved address.

4. **Contact page styling & business config (`src/app/globals.css`, `.env.local`)**
   - Fix `.field` height mismatch (`height: 46px` on non-textarea `.field` elements so `<select>` and `<input>` align identically).
   - Populate `NEXT_PUBLIC_CONTACT_PHONE`, `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_BULK_EMAIL`, `NEXT_PUBLIC_BUSINESS_ADDRESS`, and `NEXT_PUBLIC_BUSINESS_HOURS` once verified by the business owner.

---

## Phase D — P1 Behavior-Based E2E Test Suite (`e2e/`)

Replace/augment the current 25 shell-only Playwright tests with behavior-based tests (against an isolated local Supabase test database with clearly labeled test catalogue data):
1. **PDP tests:** Image gallery renders (`galleryExists > 0`), price/MRP/discount render, switching variants updates price & max quantity, quantity `+`/`-` respects `availableStock`.
2. **Cart tests:** `Add to Cart` updates header badge, opens `CartDrawer`, persists across `page.reload()`, quantity modification & removal update `/cart` totals via `/api/cart/quote`, coupon apply/invalid coupon error handling.
3. **Checkout & Order tests:** Form validation, `QUOTE_CHANGED` handling, idempotent `POST /api/checkout` (with mocked/test-double Razorpay in isolated test env), `/orders/[orderNumber]` confirmation & `/track-order` lookup.
4. **Admin tests:** Admin sign-in, dashboard metrics, publishing a product and updating inventory.
