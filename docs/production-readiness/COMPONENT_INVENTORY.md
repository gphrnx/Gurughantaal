# Frontend Component Inventory

| File Path | Exported Component(s) | Parent / Route(s) Used | Data Dependencies | Current Status | Conditional Rendering | Reachable in Running App? |
| --- | --- | --- | --- | --- | --- | --- |
| `src/components/catalogue/fragrance-card.tsx` | `FragranceCard`, `ProductCard` | `/`, `/fragrances`, `/products/[slug]` (related) | `FragranceView`, `ProductView` | Working in preview; multi-variant bug in DB mode | Shows `AddToCartButton` if `firstVariant` exists, else `"View Details"` / `"Details"` | Yes (preview branch only) |
| `src/components/catalogue/product-gallery.tsx` | `ProductGallery` | `/products/[slug]` | `ProductImageView[]` | **Broken in preview mode** | `if (!activeImage) return null;` | Mounted, but renders `null` in preview mode (`images: []`) |
| `src/components/catalogue/product-purchase-panel.tsx` | `ProductPurchasePanel` | `/products/[slug]` | `ProductView` (`variants`) | Implemented; hidden behind `!variant` | `if (!variant)` renders `"Product details are being finalised"` + `/contact` link | Mounted, but only fallback branch is reachable |
| `src/components/catalogue/catalogue-filters.tsx` | `CatalogueFilters` | `/fragrances` | URL `searchParams`, `priceAvailable` | Working | Hides price & in-stock filters when `priceAvailable === false` | Yes (partial filters) |
| `src/components/catalogue/wishlist-button.tsx` | `WishlistButton` | `/products/[slug]` | `productId`, `authenticated`, `/api/wishlist` | Implemented; hidden in preview | Rendered only when `!product.isPreview` | Not reachable in preview mode |
| `src/components/cart/add-to-cart-button.tsx` | `AddToCartButton` | `FragranceCard`, `ProductCard` | `ProductView`, `ProductVariantView`, `useCartStore` | Implemented; hidden in preview | Rendered only when `firstVariant` exists | Not reachable in preview mode |
| `src/components/cart/cart-drawer.tsx` | `CartDrawer` | `(store)/layout.tsx` (via `StoreHeader` bag button) | `useCartStore`, `useUIStore` | Working | Empty state when `items.length === 0` | Yes (empty state only) |
| `src/components/cart/cart-view.tsx` | `CartView` | `/cart` | `useCartStore`, `POST /api/cart/quote` | Working UI; quote API 503 without DB | Empty state when `items.length === 0` | Yes (empty state only) |
| `src/components/checkout/checkout-form.tsx` | `CheckoutForm` | `/checkout` | `useCartStore`, `paymentsEnabled`, `storeReady`, `/api/cart/quote`, `/api/checkout` | Working UI; blocked by config; missing saved addresses | Empty cart state when `items.length === 0`; notices when `!storeReady` or `!paymentsEnabled` | Yes (empty cart state only) |
| `src/components/forms/contact-form.tsx` | `ContactForm` | `/contact`, `/bulk-orders` | `POST /api/contact` | Working UI; select height 2px off; API 503 without DB | Shows error alert on `503` | Yes |
| `src/components/layout/store-header.tsx` | `StoreHeader` | `(store)/layout.tsx` | `getCurrentUser()`, `store_settings` | Working | Announcement bar shown only if `settings.announcement_banner` is set | Yes |
| `src/components/layout/header-client.tsx` | `HeaderClient` | `StoreHeader` | `useCartStore`, `useUIStore` | Working (`Shop Now` points to `/fragrances`) | Mobile nav & search overlays | Yes |
| `src/components/layout/footer.tsx` | `StoreFooter` | `(store)/layout.tsx` | `business`, `razorpayConfigured` | Working | Shows verified contact notice & Razorpay status | Yes |
| `src/components/orders/order-view.tsx` | `OrderView` | `/orders/[orderNumber]`, `/account/orders/[orderNumber]` | `GET /api/orders/[orderNumber]`, `/api/payments/razorpay/*` | Implemented; requires DB | Shows error without token/auth; shows reconciliation/retry states | Only error state reachable without DB |
| `src/components/orders/track-order-form.tsx` | `TrackOrderForm` | `/track-order` | `POST /api/orders/track` | Working UI; API 503 without DB | Shows result card when order found | Yes |
| `src/components/account/address-fields.tsx` | `AddressFields` | `/account/addresses` | Account server actions | Implemented; **not reused in `CheckoutForm`** | — | Behind `/login` (requires DB) |
| `src/components/account/wishlist-remove-button.tsx` | `WishlistRemoveButton` | `/wishlist`, `/account/wishlist` | `/api/wishlist` | Implemented | — | Behind `/login` (requires DB) |
| `src/components/admin/admin-nav.tsx` | `AdminNav` | `src/app/admin/layout.tsx` | `isSuperAdmin` | Implemented; behind `AdminGate` | Settings/Audit links for superAdmin | Behind `AdminGate` (requires DB) |
| `src/components/brand/logo.tsx` | `BrandLogo` | Header, Footer, Auth, Admin | `logoUrl` | Working | — | Yes |
| `src/components/ui/overlay-panel.tsx` | `OverlayPanel` | `CartDrawer`, `HeaderClient` (search & mobile nav) | `open`, `onClose` | Working | Focus trap & backdrop | Yes |
| `src/components/ui/toast-region.tsx` | `ToastRegion` | `src/app/layout.tsx` | `useUIStore` | Working | Renders active toasts | Yes |

**Orphaned / Duplicated Logic Findings:**
- No completely orphaned commerce components were found — `ProductPurchasePanel`, `AddToCartButton`, `CartDrawer`, `CartView`, `CheckoutForm`, and `OrderView` are all wired into routes, but hidden at runtime due to `variants: []` in preview mode.
- **Partial duplication:** `CheckoutForm` duplicates address input fields instead of sharing `AddressFields` (`src/components/account/address-fields.tsx`) and does not load saved addresses for authenticated users.
