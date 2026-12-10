-- Phase 1.2: Missing foreign-key and query indexes
-- Note: Standard Supabase migrations run inside a transaction block, so
-- CREATE INDEX CONCURRENTLY cannot be used here. Each CREATE INDEX acquires
-- a SHARE lock on the target table (blocking concurrent writes for the duration
-- of the index build, which is sub-second on MVP-scale tables). For large
-- production tables, pre-create these indexes CONCURRENTLY outside a transaction.

-- Foreign-key indexes on ON DELETE RESTRICT / CASCADE columns
create index if not exists order_items_variant_idx
  on public.order_items (variant_id);

create index if not exists order_items_product_idx
  on public.order_items (product_id);

create index if not exists stock_reservations_variant_idx
  on public.stock_reservations (variant_id);

create index if not exists refunds_payment_idx
  on public.refunds (payment_id);

create index if not exists wishlist_items_product_idx
  on public.wishlist_items (product_id);

-- Query-path indexes
create index if not exists orders_email_idx
  on public.orders (email);

create index if not exists inventory_movements_reference_idx
  on public.inventory_movements (reference_type, reference_id)
  where reference_id is not null;

create index if not exists coupon_redemptions_coupon_email_idx
  on public.coupon_redemptions (coupon_id, email)
  where status in ('reserved', 'applied');

create index if not exists payment_events_provider_payment_idx
  on public.payment_events (provider_payment_id)
  where provider_payment_id is not null;

-- Supporting FK indexes for user/staff lookups
create index if not exists coupon_redemptions_user_idx
  on public.coupon_redemptions (user_id)
  where user_id is not null;

create index if not exists contact_enquiries_assigned_idx
  on public.contact_enquiries (assigned_to)
  where assigned_to is not null;
