-- Vasudhaiva initial schema
-- All monetary values are integer paise. All timestamps are UTC timestamptz.
-- Business display timestamps use Asia/Kolkata in the application layer.

create extension if not exists pgcrypto;
create extension if not exists citext;

-- ─────────────────────────────────────────────────────────────
-- Enums
-- ─────────────────────────────────────────────────────────────
create type public.app_role as enum ('customer', 'staff', 'admin');
create type public.fragrance_category as enum ('floral', 'woody', 'herbal', 'spiritual', 'traditional', 'refreshing');
create type public.product_type as enum ('agarbatti', 'dhupbatti');
create type public.product_status as enum ('draft', 'published', 'archived');
create type public.payment_status as enum ('pending', 'paid', 'failed', 'partially_refunded', 'refunded');
create type public.fulfilment_status as enum (
  'pending_confirmation', 'confirmed', 'processing', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'
);
create type public.reservation_status as enum ('active', 'released', 'consumed', 'expired');
create type public.inventory_reason as enum (
  'restock', 'sale', 'reservation', 'reservation_release', 'adjustment', 'return', 'damage', 'correction'
);
create type public.shipment_status as enum ('pending', 'label_created', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'returned', 'failed');
create type public.refund_status as enum ('initiated', 'processing', 'processed', 'failed', 'cancelled');
create type public.coupon_type as enum ('percentage', 'fixed');
create type public.enquiry_status as enum ('new', 'in_progress', 'resolved', 'closed', 'spam');
create type public.content_status as enum ('draft', 'published', 'archived');
create type public.notification_status as enum ('pending', 'sent', 'failed', 'skipped');
create type public.redemption_status as enum ('reserved', 'applied', 'released');

-- ─────────────────────────────────────────────────────────────
-- Shared helpers
-- ─────────────────────────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create sequence if not exists public.order_number_seq start with 1001;

create or replace function public.next_order_number()
returns text
language sql
volatile
as $$
  select 'VQ-' || to_char((now() at time zone 'Asia/Kolkata'), 'YYYYMMDD') || '-' ||
         lpad(nextval('public.order_number_seq')::text, 6, '0');
$$;

-- ─────────────────────────────────────────────────────────────
-- Identity, roles and addresses
-- ─────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  email citext,
  avatar_url text,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint profiles_full_name_length check (full_name is null or char_length(full_name) between 1 and 120),
  constraint profiles_phone_format check (phone is null or phone ~ '^\+?[0-9][0-9 -]{7,18}$')
);

create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null default 'customer',
  granted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  unique (user_id, role)
);

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  label text,
  recipient_name text not null,
  phone text not null,
  line1 text not null,
  line2 text,
  landmark text,
  city text not null,
  state text not null,
  postal_code text not null,
  country text not null default 'India',
  is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint addresses_phone_format check (phone ~ '^\+?[0-9][0-9 -]{7,18}$'),
  constraint addresses_pin_format check (postal_code ~ '^[1-9][0-9]{5}$'),
  constraint addresses_country check (country = 'India')
);

create unique index addresses_one_default_per_user
  on public.addresses (user_id)
  where is_default = true;

create index addresses_user_id_idx on public.addresses (user_id);

create table public.user_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  reason text,
  status text not null default 'requested' check (status in ('requested', 'in_review', 'completed', 'rejected')),
  requested_at timestamptz not null default timezone('utc', now()),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz
);

-- ─────────────────────────────────────────────────────────────
-- Catalogue
-- ─────────────────────────────────────────────────────────────
create table public.fragrances (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  hindi_name text not null,
  english_name text not null,
  description text not null default '',
  category public.fragrance_category not null,
  image_url text,
  accent text,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint fragrances_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint categories_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  fragrance_id uuid not null references public.fragrances(id) on delete restrict,
  category_id uuid references public.categories(id) on delete set null,
  slug text not null unique,
  short_description text,
  description text,
  product_type public.product_type,
  status public.product_status not null default 'draft',
  featured boolean not null default false,
  ingredients text,
  fragrance_profile text,
  how_to_use text,
  safety_guidance text,
  net_quantity text,
  hsn_code text,
  country_of_origin text,
  manufacturer_name text,
  manufacturer_address text,
  packer_name text,
  packer_address text,
  consumer_care text,
  seo_title text,
  seo_description text,
  published_at timestamptz,
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint products_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  constraint products_published_at check (
    (status = 'published' and published_at is not null) or status <> 'published'
  )
);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete restrict,
  sku text not null unique,
  pack_label text not null,
  net_quantity text,
  weight_grams integer,
  mrp_paise integer not null,
  price_paise integer not null,
  tax_rate_bps integer not null default 0,
  stock_available integer not null default 0,
  stock_reserved integer not null default 0,
  low_stock_threshold integer not null default 5,
  active boolean not null default true,
  position integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint variants_mrp_positive check (mrp_paise >= 0),
  constraint variants_price_positive check (price_paise >= 0),
  constraint variants_price_not_above_mrp check (price_paise <= mrp_paise),
  constraint variants_tax_rate check (tax_rate_bps between 0 and 5000),
  constraint variants_stock_nonnegative check (stock_available >= 0 and stock_reserved >= 0),
  constraint variants_reserved_within_stock check (stock_reserved <= stock_available),
  constraint variants_weight_positive check (weight_grams is null or weight_grams > 0),
  constraint variants_low_stock_positive check (low_stock_threshold >= 0)
);

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  url text not null,
  storage_path text,
  alt_text text,
  width integer,
  height integer,
  position integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  unique (product_id, position)
);

create index products_fragrance_id_idx on public.products (fragrance_id);
create index products_category_id_idx on public.products (category_id);
create index products_status_featured_idx on public.products (status, featured);
create index product_variants_product_id_idx on public.product_variants (product_id);
create index product_variants_stock_idx on public.product_variants (stock_available, stock_reserved);
create index product_images_product_id_idx on public.product_images (product_id, position);

-- ─────────────────────────────────────────────────────────────
-- Inventory
-- ─────────────────────────────────────────────────────────────
create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  delta integer not null,
  reason public.inventory_reason not null,
  reference_type text,
  reference_id uuid,
  note text,
  stock_after integer not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint inventory_delta_nonzero check (delta <> 0),
  constraint inventory_stock_after_nonnegative check (stock_after >= 0)
);

create index inventory_movements_variant_idx on public.inventory_movements (variant_id, created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Carts and wishlists
-- ─────────────────────────────────────────────────────────────
create table public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  quantity integer not null default 1,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (cart_id, variant_id),
  constraint cart_items_quantity check (quantity between 1 and 99)
);

create index cart_items_cart_idx on public.cart_items (cart_id);

create table public.wishlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create table public.wishlist_items (
  id uuid primary key default gen_random_uuid(),
  wishlist_id uuid not null references public.wishlists(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now()),
  unique (wishlist_id, product_id)
);

-- ─────────────────────────────────────────────────────────────
-- Orders and fulfilment
-- ─────────────────────────────────────────────────────────────
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique default public.next_order_number(),
  user_id uuid references public.profiles(id) on delete set null,
  guest_access_token_hash text,
  idempotency_key text unique,
  customer_name text not null,
  email citext not null,
  phone text not null,
  payment_status public.payment_status not null default 'pending',
  fulfilment_status public.fulfilment_status not null default 'pending_confirmation',
  payment_method text not null default 'razorpay',
  currency text not null default 'INR',
  subtotal_paise integer not null,
  discount_paise integer not null default 0,
  tax_paise integer not null default 0,
  shipping_paise integer not null default 0,
  total_paise integer not null,
  coupon_id uuid,
  coupon_code text,
  customer_note text,
  reservation_expires_at timestamptz,
  placed_at timestamptz not null default timezone('utc', now()),
  paid_at timestamptz,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint orders_currency_inr check (currency = 'INR'),
  constraint orders_amounts_nonnegative check (
    subtotal_paise >= 0 and discount_paise >= 0 and tax_paise >= 0 and shipping_paise >= 0 and total_paise >= 0
  ),
  constraint orders_total_consistent check (
    total_paise = subtotal_paise - discount_paise + shipping_paise
  ),
  constraint orders_discount_not_above_subtotal check (discount_paise <= subtotal_paise),
  constraint orders_phone_format check (phone ~ '^\+?[0-9][0-9 -]{7,18}$'),
  constraint orders_guest_token check (
    user_id is not null or guest_access_token_hash is not null
  ),
  constraint orders_paid_at check (
    (payment_status in ('paid', 'partially_refunded', 'refunded') and paid_at is not null)
    or payment_status = 'pending'
    or payment_status = 'failed'
  )
);

create index orders_user_id_idx on public.orders (user_id, created_at desc);
create index orders_payment_status_idx on public.orders (payment_status);
create index orders_fulfilment_status_idx on public.orders (fulfilment_status);
create index orders_created_at_idx on public.orders (created_at desc);
create index orders_reservation_expiry_idx on public.orders (reservation_expires_at)
  where payment_status = 'pending';

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  product_name text not null,
  hindi_name text not null,
  sku text not null,
  variant_label text not null,
  product_type public.product_type not null,
  image_url text,
  quantity integer not null,
  unit_price_paise integer not null,
  mrp_paise integer not null,
  tax_rate_bps integer not null default 0,
  tax_paise integer not null default 0,
  line_total_paise integer not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint order_items_quantity check (quantity between 1 and 99),
  constraint order_items_amounts check (
    unit_price_paise >= 0 and mrp_paise >= 0 and tax_paise >= 0 and line_total_paise >= 0
  ),
  constraint order_items_line_total check (line_total_paise = unit_price_paise * quantity)
);

create index order_items_order_idx on public.order_items (order_id);

create table public.order_addresses (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  full_name text not null,
  phone text not null,
  email citext not null,
  line1 text not null,
  line2 text,
  landmark text,
  city text not null,
  state text not null,
  postal_code text not null,
  country text not null default 'India',
  created_at timestamptz not null default timezone('utc', now()),
  constraint order_addresses_pin check (postal_code ~ '^[1-9][0-9]{5}$'),
  constraint order_addresses_country check (country = 'India')
);

create table public.stock_reservations (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  variant_id uuid not null references public.product_variants(id) on delete restrict,
  quantity integer not null,
  status public.reservation_status not null default 'active',
  expires_at timestamptz not null,
  created_at timestamptz not null default timezone('utc', now()),
  released_at timestamptz,
  consumed_at timestamptz,
  constraint stock_reservations_quantity check (quantity > 0),
  unique (order_id, variant_id)
);

create index stock_reservations_active_idx on public.stock_reservations (status, expires_at);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null default 'razorpay',
  provider_order_id text unique,
  provider_payment_id text unique,
  amount_paise integer not null,
  currency text not null default 'INR',
  status public.payment_status not null default 'pending',
  method text,
  captured boolean not null default false,
  fee_paise integer,
  tax_on_fee_paise integer,
  error_code text,
  error_description text,
  raw_summary jsonb,
  idempotency_key text unique,
  authorized_at timestamptz,
  captured_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint payments_amount_positive check (amount_paise > 0),
  constraint payments_currency_inr check (currency = 'INR')
);

create index payments_order_idx on public.payments (order_id);

create table public.payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null default 'razorpay',
  event_id text not null,
  event_type text not null,
  provider_order_id text,
  provider_payment_id text,
  payload jsonb,
  signature_verified boolean not null default false,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'processed', 'ignored', 'failed')),
  error_message text,
  processed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  unique (provider, event_id)
);

create index payment_events_order_idx on public.payment_events (provider_order_id);
create index payment_events_processing_idx on public.payment_events (processing_status, created_at);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete restrict,
  payment_id uuid not null references public.payments(id) on delete restrict,
  provider_refund_id text unique,
  amount_paise integer not null,
  status public.refund_status not null default 'initiated',
  reason text not null,
  initiated_by uuid references public.profiles(id) on delete set null,
  idempotency_key text unique,
  provider_response jsonb,
  processed_at timestamptz,
  failure_reason text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint refunds_amount_positive check (amount_paise > 0)
);

create index refunds_order_idx on public.refunds (order_id);

create table public.shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  courier_name text,
  tracking_number text,
  tracking_url text,
  status public.shipment_status not null default 'pending',
  estimated_delivery_from date,
  estimated_delivery_to date,
  shipped_at timestamptz,
  delivered_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index shipments_order_idx on public.shipments (order_id);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete restrict,
  invoice_number text not null unique,
  storage_path text,
  issued_at timestamptz not null default timezone('utc', now()),
  created_by uuid references public.profiles(id) on delete set null
);

create table public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  from_payment_status public.payment_status,
  to_payment_status public.payment_status,
  from_fulfilment_status public.fulfilment_status,
  to_fulfilment_status public.fulfilment_status,
  note text,
  changed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

create index order_status_history_order_idx on public.order_status_history (order_id, created_at desc);

create or replace function public.log_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (old.payment_status is distinct from new.payment_status)
     or (old.fulfilment_status is distinct from new.fulfilment_status) then
    insert into public.order_status_history (
      order_id, from_payment_status, to_payment_status,
      from_fulfilment_status, to_fulfilment_status, changed_by
    ) values (
      new.id, old.payment_status, new.payment_status,
      old.fulfilment_status, new.fulfilment_status, auth.uid()
    );
  end if;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Coupons
-- ─────────────────────────────────────────────────────────────
create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code citext not null unique,
  description text,
  discount_type public.coupon_type not null,
  discount_value integer not null,
  minimum_order_paise integer not null default 0,
  max_discount_paise integer,
  starts_at timestamptz not null default timezone('utc', now()),
  expires_at timestamptz,
  usage_limit integer,
  usage_count integer not null default 0,
  per_customer_limit integer not null default 1,
  applies_to_product_ids uuid[] not null default '{}',
  applies_to_category_ids uuid[] not null default '{}',
  active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint coupons_value_positive check (discount_value > 0),
  constraint coupons_percentage_bounds check (
    discount_type <> 'percentage' or discount_value between 1 and 10000
  ),
  constraint coupons_minimum_nonnegative check (minimum_order_paise >= 0),
  constraint coupons_max_discount_positive check (max_discount_paise is null or max_discount_paise > 0),
  constraint coupons_usage_limits check (
    (usage_limit is null or usage_limit > 0) and usage_count >= 0 and per_customer_limit > 0
  ),
  constraint coupons_expiry_order check (expires_at is null or expires_at > starts_at),
  constraint coupons_code_format check (code ~ '^[A-Z0-9_-]{3,32}$')
);

create table public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons(id) on delete restrict,
  order_id uuid not null unique references public.orders(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  email citext not null,
  discount_paise integer not null,
  status public.redemption_status not null default 'reserved',
  created_at timestamptz not null default timezone('utc', now()),
  applied_at timestamptz,
  released_at timestamptz,
  constraint coupon_redemptions_discount_positive check (discount_paise > 0)
);

create index coupon_redemptions_coupon_idx on public.coupon_redemptions (coupon_id);
create index coupon_redemptions_email_idx on public.coupon_redemptions (email, created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Content, enquiries, settings, operations
-- ─────────────────────────────────────────────────────────────
create table public.contact_enquiries (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  full_name text not null,
  email citext not null,
  phone text not null,
  enquiry_type text not null check (enquiry_type in ('product', 'order', 'bulk', 'wholesale', 'distributorship', 'general')),
  message text not null,
  status public.enquiry_status not null default 'new',
  internal_notes text,
  assigned_to uuid references public.profiles(id) on delete set null,
  consent_at timestamptz not null,
  source text not null default 'website',
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint enquiries_message_length check (char_length(message) between 20 and 4000)
);

create index contact_enquiries_status_idx on public.contact_enquiries (status, created_at desc);
create index contact_enquiries_email_idx on public.contact_enquiries (email);

create table public.store_settings (
  id boolean primary key default true check (id = true),
  business_name text not null default 'Vasudhaiva',
  logo_url text,
  contact_phone text,
  contact_email text,
  bulk_email text,
  business_address text,
  business_hours text,
  gstin text,
  flat_shipping_paise integer not null default 0,
  free_shipping_threshold_paise integer not null default 0,
  cod_enabled boolean not null default false,
  cod_fee_paise integer not null default 0,
  tax_config jsonb not null default '{}'::jsonb,
  shipping_zones jsonb not null default '[]'::jsonb,
  social_links jsonb not null default '{}'::jsonb,
  payment_methods jsonb not null default '{"upi": false, "cards": false, "netbanking": false}'::jsonb,
  announcement_banner text,
  homepage_content jsonb not null default '{}'::jsonb,
  featured_product_ids uuid[] not null default '{}',
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint settings_shipping_nonnegative check (flat_shipping_paise >= 0 and free_shipping_threshold_paise >= 0 and cod_fee_paise >= 0)
);

insert into public.store_settings (id) values (true) on conflict (id) do nothing;

create table public.content_pages (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body_markdown text not null,
  status public.content_status not null default 'draft',
  seo_title text,
  seo_description text,
  updated_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint content_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  ip_hash text,
  created_at timestamptz not null default timezone('utc', now())
);

create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  template text not null,
  recipient citext not null,
  status public.notification_status not null default 'pending',
  attempts integer not null default 0,
  last_error text,
  order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  sent_at timestamptz
);

create index notification_logs_status_idx on public.notification_logs (status, created_at);

create table public.rate_limits (
  key text not null,
  scope text not null,
  count integer not null default 1,
  window_start timestamptz not null default timezone('utc', now()),
  expires_at timestamptz not null,
  primary key (key, scope)
);

create index rate_limits_expiry_idx on public.rate_limits (expires_at);

-- ─────────────────────────────────────────────────────────────
-- Updated-at triggers
-- ─────────────────────────────────────────────────────────────
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger addresses_updated_at before update on public.addresses
for each row execute function public.set_updated_at();
create trigger fragrances_updated_at before update on public.fragrances
for each row execute function public.set_updated_at();
create trigger categories_updated_at before update on public.categories
for each row execute function public.set_updated_at();
create trigger products_updated_at before update on public.products
for each row execute function public.set_updated_at();
create trigger variants_updated_at before update on public.product_variants
for each row execute function public.set_updated_at();
create trigger carts_updated_at before update on public.carts
for each row execute function public.set_updated_at();
create trigger cart_items_updated_at before update on public.cart_items
for each row execute function public.set_updated_at();
create trigger orders_updated_at before update on public.orders
for each row execute function public.set_updated_at();
create trigger payments_updated_at before update on public.payments
for each row execute function public.set_updated_at();
create trigger refunds_updated_at before update on public.refunds
for each row execute function public.set_updated_at();
create trigger shipments_updated_at before update on public.shipments
for each row execute function public.set_updated_at();
create trigger coupons_updated_at before update on public.coupons
for each row execute function public.set_updated_at();
create trigger enquiries_updated_at before update on public.contact_enquiries
for each row execute function public.set_updated_at();
create trigger settings_updated_at before update on public.store_settings
for each row execute function public.set_updated_at();
create trigger content_updated_at before update on public.content_pages
for each row execute function public.set_updated_at();

create trigger orders_status_history after update on public.orders
for each row execute function public.log_order_status_change();

-- ─────────────────────────────────────────────────────────────
-- Authorization helpers
-- ─────────────────────────────────────────────────────────────
create or replace function public.has_role(required_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role = required_role
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('admin');
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role in ('admin', 'staff')
  );
$$;

revoke all on function public.has_role(public.app_role) from public;
revoke all on function public.is_admin() from public;
revoke all on function public.is_staff() from public;
grant execute on function public.has_role(public.app_role) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;

-- ─────────────────────────────────────────────────────────────
-- New auth user bootstrap
-- ─────────────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, email)
  values (
    new.id,
    nullif(new.raw_user_meta_data->>'full_name', ''),
    nullif(new.raw_user_meta_data->>'phone', ''),
    new.email
  )
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'customer')
  on conflict (user_id, role) do nothing;

  insert into public.carts (user_id) values (new.id)
  on conflict (user_id) do nothing;

  insert into public.wishlists (user_id) values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ─────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.addresses enable row level security;
alter table public.user_deletion_requests enable row level security;
alter table public.fragrances enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_images enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.wishlists enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_addresses enable row level security;
alter table public.stock_reservations enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
alter table public.refunds enable row level security;
alter table public.shipments enable row level security;
alter table public.invoices enable row level security;
alter table public.order_status_history enable row level security;
alter table public.coupons enable row level security;
alter table public.coupon_redemptions enable row level security;
alter table public.contact_enquiries enable row level security;
alter table public.store_settings enable row level security;
alter table public.content_pages enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notification_logs enable row level security;
alter table public.rate_limits enable row level security;

-- Profiles
create policy profiles_select_own on public.profiles
for select using (id = auth.uid() or public.is_staff());
create policy profiles_update_own on public.profiles
for update using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_admin_update on public.profiles
for update using (public.is_admin()) with check (public.is_admin());

-- Roles
create policy roles_select_own on public.user_roles
for select using (user_id = auth.uid() or public.is_admin());
create policy roles_admin_all on public.user_roles
for all using (public.is_admin()) with check (public.is_admin());

-- Addresses
create policy addresses_own_all on public.addresses
for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy addresses_staff_read on public.addresses
for select using (public.is_staff());

-- Deletion requests
create policy deletion_requests_own on public.user_deletion_requests
for select using (user_id = auth.uid() or public.is_admin());
create policy deletion_requests_insert on public.user_deletion_requests
for insert with check (user_id = auth.uid());
create policy deletion_requests_admin on public.user_deletion_requests
for all using (public.is_admin()) with check (public.is_admin());

-- Public catalogue
create policy fragrances_public_read on public.fragrances
for select using (active = true or public.is_staff());
create policy fragrances_staff_write on public.fragrances
for all using (public.is_staff()) with check (public.is_staff());

create policy categories_public_read on public.categories
for select using (active = true or public.is_staff());
create policy categories_staff_write on public.categories
for all using (public.is_staff()) with check (public.is_staff());

create policy products_public_read on public.products
for select using (status = 'published' or public.is_staff());
create policy products_staff_write on public.products
for all using (public.is_staff()) with check (public.is_staff());

create policy variants_public_read on public.product_variants
for select using (
  active = true and exists (
    select 1 from public.products p
    where p.id = product_id and p.status = 'published'
  )
  or public.is_staff()
);
create policy variants_staff_write on public.product_variants
for all using (public.is_staff()) with check (public.is_staff());

create policy images_public_read on public.product_images
for select using (
  exists (
    select 1 from public.products p
    where p.id = product_id and p.status = 'published'
  )
  or public.is_staff()
);
create policy images_staff_write on public.product_images
for all using (public.is_staff()) with check (public.is_staff());

-- Inventory
create policy inventory_staff_all on public.inventory_movements
for all using (public.is_staff()) with check (public.is_staff());

-- Cart
create policy carts_own_all on public.carts
for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy cart_items_own_all on public.cart_items
for all using (
  exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid())
) with check (
  exists (select 1 from public.carts c where c.id = cart_id and c.user_id = auth.uid())
);

-- Wishlist
create policy wishlists_own_all on public.wishlists
for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy wishlist_items_own_all on public.wishlist_items
for all using (
  exists (select 1 from public.wishlists w where w.id = wishlist_id and w.user_id = auth.uid())
) with check (
  exists (select 1 from public.wishlists w where w.id = wishlist_id and w.user_id = auth.uid())
);

-- Orders: customers see their own; guest access is via a server-verified token API.
create policy orders_own_read on public.orders
for select using (user_id = auth.uid() or public.is_staff());
create policy orders_staff_update on public.orders
for update using (public.is_staff()) with check (public.is_staff());

create policy order_items_own_read on public.order_items
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy order_addresses_own_read on public.order_addresses
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy stock_reservations_staff_read on public.stock_reservations
for select using (public.is_staff());
create policy payments_own_read on public.payments
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy refunds_own_read on public.refunds
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy shipments_own_read on public.shipments
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy shipments_staff_write on public.shipments
for all using (public.is_staff()) with check (public.is_staff());
create policy invoices_own_read on public.invoices
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);
create policy status_history_own_read on public.order_status_history
for select using (
  exists (select 1 from public.orders o where o.id = order_id and (o.user_id = auth.uid() or public.is_staff()))
);

create policy payment_events_staff_read on public.payment_events
for select using (public.is_staff());

-- Coupons
create policy coupons_staff_read on public.coupons
for select using (public.is_staff());
create policy coupons_admin_write on public.coupons
for all using (public.is_admin()) with check (public.is_admin());
create policy coupon_redemptions_own_read on public.coupon_redemptions
for select using (user_id = auth.uid() or public.is_staff());
create policy coupon_redemptions_admin_write on public.coupon_redemptions
for all using (public.is_admin()) with check (public.is_admin());

-- Enquiries
create policy enquiries_staff_read on public.contact_enquiries
for select using (public.is_staff());
create policy enquiries_staff_update on public.contact_enquiries
for update using (public.is_staff()) with check (public.is_staff());
create policy enquiries_admin_delete on public.contact_enquiries
for delete using (public.is_admin());

-- Settings and content
create policy settings_public_read on public.store_settings
for select using (true);
create policy settings_admin_write on public.store_settings
for update using (public.is_admin()) with check (public.is_admin());

create policy content_public_read on public.content_pages
for select using (status = 'published' or public.is_staff());
create policy content_admin_write on public.content_pages
for all using (public.is_admin()) with check (public.is_admin());

-- Audit / notifications / rate limits are server-only.
create policy audit_admin_read on public.audit_logs
for select using (public.is_admin());
create policy notifications_staff_read on public.notification_logs
for select using (public.is_staff());
create policy rate_limits_no_access on public.rate_limits
for all using (false) with check (false);

revoke all on public.rate_limits from anon, authenticated;
revoke all on public.payment_events from anon, authenticated;
revoke all on public.audit_logs from anon, authenticated;
revoke all on public.notification_logs from anon, authenticated;

grant select on public.fragrances, public.categories, public.products,
  public.product_variants, public.product_images, public.store_settings,
  public.content_pages to anon, authenticated;
grant select, insert, update, delete on public.carts, public.cart_items,
  public.wishlists, public.wishlist_items, public.addresses to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.orders, public.order_items, public.order_addresses,
  public.payments, public.refunds, public.shipments, public.invoices,
  public.order_status_history to authenticated;
grant select on public.user_roles to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Storage
-- ─────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images', 'product-images', true, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
) on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'private-documents', 'private-documents', false, 10485760,
  array['application/pdf']
) on conflict (id) do nothing;

create policy product_images_public_read on storage.objects
for select using (bucket_id = 'product-images');

create policy product_images_staff_write on storage.objects
for all using (bucket_id = 'product-images' and public.is_staff())
with check (bucket_id = 'product-images' and public.is_staff());

create policy private_documents_staff_all on storage.objects
for all using (bucket_id = 'private-documents' and public.is_staff())
with check (bucket_id = 'private-documents' and public.is_staff());
