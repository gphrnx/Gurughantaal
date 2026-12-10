# Customer Journey & Route Audit

## 1. Complete Route & Page Inventory

| Route | Source File | Data Source | Auth Required | Env Dependencies | Key Components Rendered | Working Functionality | Missing / Broken / Hidden | Browser Verification (`localhost:3001`) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | `src/app/(store)/page.tsx` | `getFragranceCatalogue()` (static fallback when DB off) | No | Optional Supabase | `FragranceCard`, `ProductCard` (featured), `Reveal` | Hero, highlights, 13 fragrance cards, category links, values | Featured section hidden (`variants.length === 0`); cards show `"Format to be announced"` & `"View Details"` | `200 OK`, 0 console errors, 0 overflow (360–1440px) |
| `/fragrances` | `src/app/(store)/fragrances/page.tsx` | `getFragranceCatalogue()` | No | Optional Supabase | `CatalogueFilters`, `FragranceCard` | Category pills, search `q`, sort, 13 fragrance cards | Price/in-stock filters hidden (`priceAvailable === false`); no Add to Cart; no multi-product per fragrance view | `200 OK`, 13 cards, 13 `"View Details"`, 0 `"Add to Cart"` |
| `/products/[slug]` | `src/app/(store)/products/[slug]/page.tsx` | `getProductBySlug()` + `getFragranceCatalogue()` | No | Optional Supabase | `ProductGallery`, `ProductPurchasePanel`, `WishlistButton`, `ProductCard` | Breadcrumb, Hindi/English title, ritual/safety/shipping info, related cards | **Blank image area** (`images: []` in preview); purchase panel hidden (`!variant`); `"Enquire"` lacks `?fragrance=` | `200 OK` on `/products/kasturi`; `galleryExists: 0`; `"Product details are being finalised"` |
| `/cart` | `src/app/(store)/cart/page.tsx` | `useCartStore` (`localStorage`) + `POST /api/cart/quote` | No | Supabase (for `/api/cart/quote`) | `CartView` | Empty cart state, item list, qty +/-, remove, clear, coupon input | Without Supabase, quote returns `503`; no explicit Apply/Remove coupon button | `200 OK`, renders `"Your cart is waiting"` |
| `/checkout` | `src/app/(store)/checkout/page.tsx` | `useCartStore` + `POST /api/cart/quote` + `POST /api/checkout` | No (guest supported) | Supabase + Razorpay | `CheckoutForm` | Empty cart state, form validation, honest warning notices | Submit disabled when `!storeReady \|\| !paymentsEnabled`; no saved address selector for logged-in users | `200 OK`, renders `"Your cart is empty"` |
| `/wishlist` | `src/app/(store)/wishlist/page.tsx` | `wishlists` + `wishlist_items` | Yes (renders sign-in prompt or DB notice) | Supabase | `WishlistRemoveButton` | Config notice when DB off; sign-in prompt when logged out | Inaccessible until Supabase is configured | `200 OK`, renders `"My Wishlist"` + config notice |
| `/orders/[orderNumber]` | `src/app/(store)/orders/[orderNumber]/page.tsx` | `GET /api/orders/[orderNumber]` | Guest token or User | Supabase + Razorpay (for retry) | `OrderView` | Order summary, timeline, reconciliation notice, retry payment | Requires Supabase; unreachable in preview mode | Not tested with live order (no DB) |
| `/track-order` | `src/app/(store)/track-order/page.tsx` | `POST /api/orders/track` | No (order # + email) | Supabase | `TrackOrderForm` | Form renders and validates | Tracking lookup returns `503` without Supabase | `200 OK`, renders `"Track My Order"` |
| `/contact` | `src/app/(store)/contact/page.tsx` | `business` env + `POST /api/contact` | No | Optional `NEXT_PUBLIC_*`, Supabase for submit | `ContactForm` | Form validation, honeypot, honest placeholders | 4 `"being verified"` placeholders; `#contact-type` select 2px shorter than input; ignores query params | `200 OK`, `phoneHeight: 48.375` vs `typeSelectHeight: 46.375` |
| `/bulk-orders` | `src/app/(store)/bulk-orders/page.tsx` | `business` env + `POST /api/contact` | No | Supabase for submit | `ContactForm` (`defaultEnquiryType="bulk"`) | Audience cards, bulk enquiry form | Submission returns `503` without Supabase | `200 OK`, renders `"Business & Bulk Enquiries"` |
| `/about` | `src/app/(store)/about/page.tsx` | Static | No | None | Static content | Brand story | None | `200 OK` |
| `/why-vasudhaiva` | `src/app/(store)/why-vasudhaiva/page.tsx` | Static | No | None | Static content | Brand philosophy | None | `200 OK` |
| `/policies/[slug]` | `src/app/(store)/policies/[slug]/page.tsx` | `src/lib/policies.ts` | No | None | Static policy renderer | Shipping, Returns, Privacy, Terms | None | `200 OK` on `/policies/shipping` |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | `src/app/(auth)/*/page.tsx` | Supabase Auth | No | Supabase | Auth forms | Forms render; honest notice if auth unconfigured | Cannot sign in without Supabase | `200 OK` on `/login`, `/signup` |
| `/account`, `/account/orders`, `/account/orders/[orderNumber]`, `/account/addresses`, `/account/profile`, `/account/wishlist` | `src/app/(store)/account/*/page.tsx` | Supabase Auth + tables | Yes | Supabase | Account nav, forms | Redirects unauthenticated users to `/login?next=/account` | Requires Supabase | `/account` redirects to `/login?next=/account` (`200 OK`) |
| `/admin`, `/admin/products`, `/admin/products/new`, `/admin/products/[id]`, `/admin/categories`, `/admin/inventory`, `/admin/orders`, `/admin/orders/[orderNumber]`, `/admin/coupons`, `/admin/customers`, `/admin/enquiries`, `/admin/content`, `/admin/settings` | `src/app/admin/**/page.tsx` | Supabase Auth + `user_roles` + tables | Yes (`admin` or `staff`) | Supabase | `AdminNav`, admin tables/forms | Gated behind `AdminGate` | Reports `"The store database is not configured in this environment."` | `200 OK`, renders `AdminGate` |

**Disconnected / Missing Routes:**
- No `/products` index route (all product browsing goes through `/fragrances`).
- No `/fragrances/[slug]` route (if a fragrance has both Agarbatti and Dhupbatti `products`, there is no dedicated fragrance-level page to choose between them).

---

## 2. End-to-End Customer Journey Trace

1. **Discovery (`/` → `/fragrances`):**
   - Header `"Shop Now"` and Hero `"Shop Now"` both link to `/fragrances`.
   - In preview mode, `/fragrances` renders 13 `FragranceCard` items from `fragranceSeed` with `"Format to be announced"` and `"View Details"`.
2. **Product Detail (`/products/kasturi`):**
   - Image column is **blank** because `previewProduct()` sets `images: []` and `ProductGallery` returns `null`.
   - Purchase column shows `"Product details are being finalised"` and `"Enquire About This Fragrance"` → `/contact` (without `?fragrance=kasturi`).
   - In database mode (once products are published with variants), `ProductPurchasePanel` renders price, MRP, discount, pack-size buttons, stock-aware quantity selector, `Add to Cart`, `Buy Now`, and PIN-code check.
3. **Add to Cart & Cart (`/cart` + `CartDrawer`):**
   - `AddToCartButton` and `ProductPurchasePanel.addToCart` validate `unitPricePaise > 0` and `availableStock > 0`, update `useCartStore` (`localStorage`), show toast, and open `CartDrawer`.
   - `CartView` debounces `POST /api/cart/quote` to fetch authoritative server-side subtotal, coupon discount, shipping, and included tax.
4. **Checkout (`/checkout`):**
   - `CheckoutForm` validates contact + delivery address + consent via `checkoutFormSchema`, fetches `/api/cart/quote`, and submits `POST /api/checkout` with `idempotencyKey`, `guestSessionId`, and `expectedTotalPaise`.
   - `POST /api/checkout` requires both `supabaseConfigured` and `razorpayConfigured`. When Razorpay is pending, `CheckoutForm` disables `"Pay Securely"` and shows an honest notice without creating fake orders or unnecessary stock reservations.
5. **Payment & Order Confirmation (`/orders/[orderNumber]`):**
   - Razorpay modal triggers `POST /api/payments/razorpay/verify`, clears cart on `"paid"`, and routes to `/orders/[orderNumber]?token=...`.
   - `OrderView` handles `pending_verification`, `reconciliationRequired`, `failed` (retry payment), and `paid` states.
