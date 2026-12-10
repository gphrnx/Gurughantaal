# Admin setup

## Roles

| Role | Capabilities |
| --- | --- |
| `customer` | Own account, addresses, wishlist, own orders |
| `staff` | Dashboard, catalogue/products, categories (create/edit), variants, images, inventory, orders and shipments, enquiries, content, read-only settings |
| `admin` | Everything staff can do, plus categories deletion, coupons, customer roles, store settings and Razorpay refunds |

Roles are stored in `public.user_roles` and enforced by row-level security. Server actions re-check the role before every mutation; hiding a link is never the only control.

## Apply migrations

Apply the migrations in `supabase/migrations/` in timestamp order before using the admin tools. The admin operations module depends on:

- `202612040001_initial_schema.sql`
- `202612040002_commerce_functions.sql`
- `202612050001_admin_operations.sql`

The last migration adds the dashboard, customer-overview, cancellation, refund and audit functions, plus the column-level write grants that stop staff from editing payment status directly.

## Create the first administrator

1. Sign up normally at `/signup`.
2. In the Supabase SQL editor, run:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where email = 'owner@example.com'
on conflict (user_id, role) do nothing;
```

3. Sign out and back in.
4. Visit `/admin`.

If the page says the account is signed in but does not have access, the role insert did not apply or the session is stale. Sign out and back in.

## Add staff

```sql
insert into public.user_roles (user_id, role)
select id, 'staff'::public.app_role
from auth.users
where email = 'team@example.com'
on conflict (user_id, role) do nothing;
```

## Onboard the catalogue

The seed creates thirteen fragrance rows and thirteen **draft** products. No prices, pack sizes or stock are invented.

For each product:

1. Open `/admin/products` and choose **New product** (or edit an existing draft).
2. Assign the fragrance and an optional category, and confirm the description, format, safety text and compliance fields.
3. Add at least one pack variant with:
   - pack label and net quantity
   - MRP and selling price in rupees (stored as paise)
   - GST rate in basis points
   - low-stock threshold
4. Upload product images (JPEG, PNG, WebP or AVIF, up to 5 MB each) and order them with the arrow controls.
5. Use `/admin/inventory` to receive opening stock with a note. Every change writes an `inventory_movements` row.
6. Only then set the product status to **Published**.

An active variant must have a selling price above zero. Publishing is blocked unless at least one active, priced variant exists, and you cannot deactivate the last one on a published product.

## Inventory rules

- Sellable stock = `stock_available - stock_reserved`.
- Unpaid orders reserve stock; the reservation is released when it expires or when an unpaid order is cancelled.
- Stock cannot be reduced below the reserved quantity.
- Every manual adjustment writes to `inventory_movements` with the resulting stock level.
- Use the inventory page to review low-stock variants and recent movements.

## Order operations

- Payment status is driven by verified Razorpay capture events and cannot be edited in the admin UI.
- Update fulfilment status only when the operational step has actually happened.
- Add courier name, tracking number and tracking URL when dispatching.
- The customer sees the same fulfilment state on `/track-order` and `/account/orders`.
- **Cancel unpaid orders** from the order detail page. This releases reserved stock and coupon usage transactionally. Paid orders must be refunded instead.
- **Refunds** are admin-only and require Razorpay keys. The refund is created with Razorpay first, then recorded against the payment. If Razorpay accepts the refund but the local record fails, the provider reference is shown so finance can reconcile it instead of retrying and double-refunding.
- Refund notification emails are sent when email is configured.

## Customers, coupons and roles

- `/admin/customers` shows accounts, order counts, lifetime paid value and roles.
- Administrators can grant or revoke `staff` and `admin`. You cannot change your own roles, and the last administrator cannot be revoked.
- `/admin/coupons` is admin-only. Percentage values are entered as percentages and stored as basis points; fixed amounts are entered in rupees and stored as paise.
- Coupon usage is counted against reservations and released when an order expires or is cancelled.

## Store settings

Administrators can update business contact details, shipping charges, the free-shipping threshold, announcement banner, logo URL, GSTIN, business hours, default GST rate, tax-inclusive pricing and social links. Only enter details, charges and tax rates that the business has confirmed.

- The logo must be a bundled `/assets/...` image or a public Supabase Storage URL.
- Variant-level GST rates always take precedence over the default.
- Blank social links are hidden from the storefront.

## Content pages

The editor stores Markdown in `content_pages`. The four policy pages are currently served from reviewed application copy (`src/lib/policies.ts`) so that legal text is version-controlled. Use the content editor for additional editorial pages once a renderer is added.
