# Gurughantaal (Vasudhaiva) — Authoritative Pricing Architecture

**Last Updated:** 2026-12-08  
**Phase:** 3 (Pricing, Coupons, Tax and Shipping Integrity)

---

## 1. Single Source of Truth

All authoritative pricing calculations live in PostgreSQL inside `public._compute_cart_pricing(p_items, p_coupon_code, p_customer_email, p_lock)` (`supabase/migrations/202612080008_authoritative_pricing_and_coupon_scope.sql`).

- **Cart Quotation:** `src/lib/commerce/quote.ts` (`quoteCart`) delegates directly to `public.quote_cart(p_items, p_coupon_code, p_customer_email)`, which calls `_compute_cart_pricing(..., p_lock => false)`.
- **Order Creation:** `public.create_order(..., p_expected_total_paise)` calls `_compute_cart_pricing(..., p_lock => true)` while holding `FOR UPDATE` locks on `product_variants` (in `variant_id ASC` order) and `coupons`.
- **Zero Drift:** Because quotation and order creation execute the exact same SQL arithmetic, JavaScript vs. PostgreSQL rounding discrepancies and business-rule drift are eliminated.

---

## 2. Monetary Representation & Overflow Protection

- All monetary values are stored and computed in **integer paise** (`1 INR = 100 paise`).
- Percentage rates (`product_variants.tax_rate_bps`, `coupons.discount_value` when `discount_type = 'percentage'`) are stored in **basis points** (`100 bps = 1%`, `10000 bps = 100%`).
- **Bounds & Overflow Protection:**
  - `quantity` per line is bounded to `1..99` (aggregated per `variant_id`), and max `20` distinct lines per cart.
  - Line subtotals, merchandise subtotal, and final total are computed in `bigint` and checked against PostgreSQL `integer` max (`2,147,483,647` paise); exceeding this raises `AMOUNT_OVERFLOW`.
  - Non-negative checks (`>= 0`) are enforced at both application validation and database `CHECK` constraints.

---

## 3. Never Trust Client Financial Values

The server ignores all client-supplied product prices, variant prices, discount amounts, shipping charges, tax rates, tax amounts, and totals. Only `variantId`, `quantity`, `couponCode`, and `expectedTotalPaise` (for drift detection) are accepted from the client.

---

## 4. Quote-to-Order Drift Detection

- `CheckoutForm` submits `expectedTotalPaise: quote.totalPaise` to `POST /api/checkout`.
- `create_order` compares the freshly computed authoritative `v_total` against `p_expected_total_paise` **before** inserting `orders`, `stock_reservations`, or `coupon_redemptions`.
- If `v_total <> p_expected_total_paise`, `create_order` raises `QUOTE_CHANGED:<expected>:<current>` and `POST /api/checkout` returns HTTP `409` (`code: "QUOTE_CHANGED"`).
- `CheckoutForm` automatically refreshes `/api/cart/quote` and requires the customer to review the updated total and submit again before initiating Razorpay payment.

---

## 5. Historical Financial Snapshots

Created orders persist immutable snapshots in `orders` (`subtotal_paise`, `discount_paise`, `tax_paise`, `shipping_paise`, `total_paise`, `tax_mode`, `coupon_id`, `coupon_code`) and `order_items` (`unit_price_paise`, `mrp_paise`, `tax_rate_bps`, `discount_paise`, `tax_paise`, `line_total_paise`). Subsequent edits to product prices, tax rates, coupons, or store settings never alter historical orders.
