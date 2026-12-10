# Gurughantaal (Vasudhaiva) — Tax and Shipping Rules

**Last Updated:** 2026-12-08  
**Phase:** 3 (Pricing, Coupons, Tax and Shipping Integrity)

---

## 1. Tax Model & Supported Mode

- **Supported MVP Mode:** **Tax-Inclusive GST pricing only** (`orders.tax_mode = 'inclusive'`).
- **Database Enforcement:**
  - `store_settings` constraint `settings_prices_include_tax` rejects `(tax_config->>'prices_include_tax') = 'false'`.
  - `orders` constraint `orders_tax_mode_inclusive` enforces `tax_mode = 'inclusive'`.
  - `orders` constraint `orders_tax_within_net` enforces `tax_paise >= 0 AND tax_paise <= (subtotal_paise - discount_paise)`.
  - `orders` constraint `orders_total_consistent` enforces `total_paise = subtotal_paise - discount_paise + shipping_paise`.
- **Admin UI:** `/admin/settings` displays `Catalogue prices include GST (required for India MVP)` as read-only and `parseTaxConfig()` always persists `prices_include_tax: true`.

---

## 2. Tax Calculation & Rounding Rules

- Each `product_variants` row carries `tax_rate_bps` (`0..5000`, i.e., `0%..50%`). Zero-rated items (`0 bps`) produce `0` tax.
- Tax is extracted **after** item-level coupon discount allocation:
  - `taxable_gross = line_subtotal_paise - item_discount_paise`
  - `line_tax_paise = round((taxable_gross::numeric * tax_rate_bps) / (10000 + tax_rate_bps))::integer`
  - PostgreSQL `round(numeric)` rounds half away from zero (`0.5 -> 1`).
- Order `tax_paise = SUM(order_items.tax_paise)`.

---

## 3. Shipping Rules

- Configured in `store_settings`:
  - `flat_shipping_paise` (`>= 0`, admin UI bounded `<= 10,000,000` paise).
  - `free_shipping_threshold_paise` (`>= 0`, `0` disables free shipping; admin UI bounded `<= 100,000,000` paise).
- **Threshold Evaluation:** Evaluated **after** merchandise discounts:
  - `net_merchandise = subtotal_paise - discount_paise`
  - If `free_shipping_threshold_paise > 0 AND net_merchandise >= free_shipping_threshold_paise`, `shipping_paise = 0`; otherwise `shipping_paise = flat_shipping_paise`.
- **Address Validation:** `create_order` validates 6-digit Indian PIN code (`^[1-9][0-9]{5}$`) and persists `country = 'India'`.
- **PIN Serviceability:** `POST /api/shipping/check` returns `serviceable: null` (no courier matrix is configured for MVP).

---

## 4. Missing Business & Legal Information (Explicitly Not Invented)

- GSTIN registration status, HSN code enforcement per SKU, interstate IGST vs. intrastate CGST/SGST split, and GST on shipping charges are **not** configured in `store_settings` and were not invented.
- PDF GST invoice generation (`public.invoices` / `pdf-lib`) remains out of scope for Phase 3.
