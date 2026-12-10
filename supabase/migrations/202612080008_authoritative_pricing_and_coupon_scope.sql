-- Phase 3A–3D: Authoritative pricing, coupon scope, deterministic discount
-- allocation, post-discount tax-inclusive GST extraction, and shipping rules.

-- ─────────────────────────────────────────────────────────────
-- 1. Schema additions & financial constraints
-- ─────────────────────────────────────────────────────────────
alter table public.orders
  add column if not exists tax_mode text not null default 'inclusive';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_tax_mode_inclusive'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_tax_mode_inclusive
      check (tax_mode = 'inclusive') not valid;
    alter table public.orders
      validate constraint orders_tax_mode_inclusive;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_tax_within_net'
      and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_tax_within_net
      check (tax_paise >= 0 and tax_paise <= (subtotal_paise - discount_paise)) not valid;
    alter table public.orders
      validate constraint orders_tax_within_net;
  end if;
end;
$$;

alter table public.order_items
  add column if not exists discount_paise integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'order_items_discount_bounds'
      and conrelid = 'public.order_items'::regclass
  ) then
    alter table public.order_items
      add constraint order_items_discount_bounds
      check (discount_paise >= 0 and discount_paise <= line_total_paise) not valid;
    alter table public.order_items
      validate constraint order_items_discount_bounds;
  end if;
end;
$$;

-- Normalize any unsupported tax-exclusive setting before adding constraint
update public.store_settings
  set tax_config = jsonb_set(coalesce(tax_config, '{}'::jsonb), '{prices_include_tax}', 'true'::jsonb, true)
  where (tax_config->>'prices_include_tax') = 'false';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'settings_prices_include_tax'
      and conrelid = 'public.store_settings'::regclass
  ) then
    alter table public.store_settings
      add constraint settings_prices_include_tax
      check ((tax_config->>'prices_include_tax') is distinct from 'false') not valid;
    alter table public.store_settings
      validate constraint settings_prices_include_tax;
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 2. Shared authoritative pricing engine (_compute_cart_pricing)
--    Used by both quote_cart() (p_lock => false) and
--    create_order() (p_lock => true) to prevent any pricing drift.
-- ─────────────────────────────────────────────────────────────
create or replace function public._compute_cart_pricing(
  p_items jsonb,
  p_coupon_code text default null,
  p_customer_email citext default null,
  p_lock boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_variant record;
  v_raw_lines jsonb := '[]'::jsonb;
  v_final_lines jsonb := '[]'::jsonb;
  v_line record;
  v_subtotal_big bigint := 0;
  v_line_subtotal_big bigint;
  v_eligible_subtotal_big bigint := 0;
  v_discount_big bigint := 0;
  v_discount integer := 0;
  v_shipping integer := 0;
  v_total_big bigint := 0;
  v_total integer := 0;
  v_tax_total integer := 0;
  v_item_count integer := 0;
  v_coupon public.coupons%rowtype;
  v_coupon_id uuid := null;
  v_coupon_code text := null;
  v_coupon_uses integer := 0;
  v_has_product_scope boolean := false;
  v_has_category_scope boolean := false;
  v_line_eligible boolean := false;
  v_flat_shipping integer := 0;
  v_free_threshold integer := 0;
  v_cod_enabled boolean := false;
  v_now timestamptz := timezone('utc', now());
  v_base_sum bigint := 0;
  v_remainder integer := 0;
  v_item_discount integer;
  v_taxable_gross bigint;
  v_line_tax integer;
  v_max_int constant bigint := 2147483647;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'TOO_MANY_LINES';
  end if;

  -- Aggregate quantities by variant_id and process in deterministic variant_id ASC order
  for v_item in
    select (value->>'variantId')::uuid as variant_id,
           sum((value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items)
    group by 1
    order by 1 asc
  loop
    if v_item.variant_id is null or v_item.quantity is null
       or v_item.quantity < 1 or v_item.quantity > 99 then
      raise exception 'INVALID_QUANTITY';
    end if;

    if p_lock then
      select v.*, p.status as product_status, p.slug as product_slug,
             p.category_id as product_category_id, p.product_type as product_type,
             f.english_name, f.hindi_name, f.image_url as fragrance_image
        into v_variant
      from public.product_variants v
      join public.products p on p.id = v.product_id
      join public.fragrances f on f.id = p.fragrance_id
      where v.id = v_item.variant_id
      for update of v;
    else
      select v.*, p.status as product_status, p.slug as product_slug,
             p.category_id as product_category_id, p.product_type as product_type,
             f.english_name, f.hindi_name, f.image_url as fragrance_image
        into v_variant
      from public.product_variants v
      join public.products p on p.id = v.product_id
      join public.fragrances f on f.id = p.fragrance_id
      where v.id = v_item.variant_id;
    end if;

    if not found then
      raise exception 'VARIANT_NOT_FOUND:%', v_item.variant_id;
    end if;
    if v_variant.product_status <> 'published' or v_variant.active = false then
      raise exception 'VARIANT_UNAVAILABLE:%', v_item.variant_id;
    end if;
    if v_variant.price_paise <= 0 then
      raise exception 'VARIANT_NOT_PRICED:%', v_item.variant_id;
    end if;
    if v_variant.product_type is null then
      raise exception 'VARIANT_TYPE_MISSING:%', v_item.variant_id;
    end if;
    if (v_variant.stock_available - v_variant.stock_reserved) < v_item.quantity then
      raise exception 'INSUFFICIENT_STOCK:%', v_variant.sku;
    end if;

    v_line_subtotal_big := v_variant.price_paise::bigint * v_item.quantity::bigint;
    if v_line_subtotal_big > v_max_int then
      raise exception 'AMOUNT_OVERFLOW';
    end if;

    v_subtotal_big := v_subtotal_big + v_line_subtotal_big;
    if v_subtotal_big > v_max_int then
      raise exception 'AMOUNT_OVERFLOW';
    end if;

    v_item_count := v_item_count + v_item.quantity;

    v_raw_lines := v_raw_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.product_id,
      'category_id', v_variant.product_category_id,
      'product_slug', v_variant.product_slug,
      'quantity', v_item.quantity,
      'unit_price_paise', v_variant.price_paise,
      'mrp_paise', v_variant.mrp_paise,
      'tax_rate_bps', v_variant.tax_rate_bps,
      'line_subtotal_paise', v_line_subtotal_big::integer,
      'available_stock', greatest(0, v_variant.stock_available - v_variant.stock_reserved),
      'product_name', v_variant.english_name,
      'hindi_name', v_variant.hindi_name,
      'sku', v_variant.sku,
      'variant_label', v_variant.pack_label,
      'image_url', coalesce(v_variant.fragrance_image, ''),
      'product_type', v_variant.product_type
    ));
  end loop;

  if v_subtotal_big <= 0 then
    raise exception 'EMPTY_CART';
  end if;

  -- Coupon validation & scoped discount calculation
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    if p_lock then
      select * into v_coupon from public.coupons
        where code = upper(trim(p_coupon_code))
        for update;
    else
      select * into v_coupon from public.coupons
        where code = upper(trim(p_coupon_code));
    end if;

    if not found or v_coupon.active = false then
      raise exception 'COUPON_INVALID';
    end if;
    if v_coupon.starts_at > v_now then
      raise exception 'COUPON_NOT_STARTED';
    end if;
    if v_coupon.expires_at is not null and v_coupon.expires_at <= v_now then
      raise exception 'COUPON_EXPIRED';
    end if;
    if v_coupon.usage_limit is not null and v_coupon.usage_count >= v_coupon.usage_limit then
      raise exception 'COUPON_EXHAUSTED';
    end if;

    if p_customer_email is not null then
      select count(*) into v_coupon_uses
      from public.coupon_redemptions
      where coupon_id = v_coupon.id
        and email = p_customer_email
        and status in ('reserved', 'applied');
      if v_coupon_uses >= v_coupon.per_customer_limit then
        raise exception 'COUPON_PER_CUSTOMER_LIMIT';
      end if;
    end if;

    v_has_product_scope := coalesce(cardinality(v_coupon.applies_to_product_ids), 0) > 0;
    v_has_category_scope := coalesce(cardinality(v_coupon.applies_to_category_ids), 0) > 0;

    for v_line in select value from jsonb_array_elements(v_raw_lines)
    loop
      v_line_eligible := (
        (not v_has_product_scope and not v_has_category_scope)
        or (v_has_product_scope and (v_line.value->>'product_id')::uuid = any(v_coupon.applies_to_product_ids))
        or (v_has_category_scope and nullif(v_line.value->>'category_id', '') is not null
            and (v_line.value->>'category_id')::uuid = any(v_coupon.applies_to_category_ids))
      );
      if v_line_eligible then
        v_eligible_subtotal_big := v_eligible_subtotal_big + (v_line.value->>'line_subtotal_paise')::bigint;
      end if;
    end loop;

    if v_eligible_subtotal_big <= 0 then
      raise exception 'COUPON_NOT_APPLICABLE';
    end if;

    if v_eligible_subtotal_big < v_coupon.minimum_order_paise then
      raise exception 'COUPON_MINIMUM_NOT_MET';
    end if;

    if v_coupon.discount_type = 'percentage' then
      v_discount_big := (v_eligible_subtotal_big * v_coupon.discount_value::bigint) / 10000;
    else
      v_discount_big := v_coupon.discount_value::bigint;
    end if;

    if v_coupon.max_discount_paise is not null then
      v_discount_big := least(v_discount_big, v_coupon.max_discount_paise::bigint);
    end if;
    v_discount_big := least(v_discount_big, v_eligible_subtotal_big);
    v_discount := v_discount_big::integer;
    v_coupon_id := v_coupon.id;
    v_coupon_code := v_coupon.code;
  end if;

  -- Deterministic item-level discount allocation (Hamilton / largest-remainder)
  -- and post-discount tax-inclusive GST extraction.
  if v_discount > 0 and v_eligible_subtotal_big > 0 then
    select coalesce(sum((v_discount::bigint * (elem.value->>'line_subtotal_paise')::bigint) / v_eligible_subtotal_big), 0)
      into v_base_sum
    from jsonb_array_elements(v_raw_lines) elem
    where (
      (not v_has_product_scope and not v_has_category_scope)
      or (v_has_product_scope and (elem.value->>'product_id')::uuid = any(v_coupon.applies_to_product_ids))
      or (v_has_category_scope and nullif(elem.value->>'category_id', '') is not null
          and (elem.value->>'category_id')::uuid = any(v_coupon.applies_to_category_ids))
    );
    v_remainder := (v_discount::bigint - v_base_sum)::integer;
  end if;

  for v_line in
    with parsed as (
      select
        elem.value,
        (elem.value->>'variant_id')::uuid as variant_id,
        (elem.value->>'line_subtotal_paise')::bigint as line_sub,
        (
          v_discount > 0 and (
            (not v_has_product_scope and not v_has_category_scope)
            or (v_has_product_scope and (elem.value->>'product_id')::uuid = any(v_coupon.applies_to_product_ids))
            or (v_has_category_scope and nullif(elem.value->>'category_id', '') is not null
                and (elem.value->>'category_id')::uuid = any(v_coupon.applies_to_category_ids))
          )
        ) as is_eligible
      from jsonb_array_elements(v_raw_lines) elem
    ),
    ranked as (
      select
        parsed.*,
        case when parsed.is_eligible and v_eligible_subtotal_big > 0
          then ((v_discount::bigint * parsed.line_sub) / v_eligible_subtotal_big)::integer
          else 0
        end as base_disc,
        case when parsed.is_eligible and v_eligible_subtotal_big > 0
          then row_number() over (
            partition by parsed.is_eligible
            order by (case when parsed.is_eligible and v_eligible_subtotal_big > 0
                        then ((v_discount::bigint * parsed.line_sub) % v_eligible_subtotal_big)
                        else 0
                      end) desc,
                     parsed.variant_id asc
          )
          else 999999
        end as rem_rank
      from parsed
    )
    select * from ranked order by variant_id asc
  loop
    v_item_discount := v_line.base_disc + case when v_line.is_eligible and v_line.rem_rank <= v_remainder then 1 else 0 end;
    v_taxable_gross := v_line.line_sub - v_item_discount::bigint;
    v_line_tax := round(
      (v_taxable_gross::numeric * (v_line.value->>'tax_rate_bps')::integer)
      / (10000 + (v_line.value->>'tax_rate_bps')::integer)
    )::integer;
    v_tax_total := v_tax_total + v_line_tax;

    v_final_lines := v_final_lines || jsonb_build_array(
      v_line.value || jsonb_build_object(
        'discount_paise', v_item_discount,
        'tax_paise', v_line_tax
      )
    );
  end loop;

  select flat_shipping_paise, free_shipping_threshold_paise, cod_enabled
    into v_flat_shipping, v_free_threshold, v_cod_enabled
  from public.store_settings where id = true;

  if coalesce(v_free_threshold, 0) > 0 and (v_subtotal_big - v_discount::bigint) >= v_free_threshold then
    v_shipping := 0;
  else
    v_shipping := coalesce(v_flat_shipping, 0);
  end if;

  v_total_big := (v_subtotal_big - v_discount::bigint) + v_shipping::bigint;
  if v_total_big > v_max_int or v_total_big < 0 then
    raise exception 'AMOUNT_OVERFLOW';
  end if;
  v_total := v_total_big::integer;

  return jsonb_build_object(
    'lines', v_final_lines,
    'subtotal_paise', v_subtotal_big::integer,
    'discount_paise', v_discount,
    'tax_paise', v_tax_total,
    'shipping_paise', v_shipping,
    'total_paise', v_total,
    'coupon_id', v_coupon_id,
    'coupon_code', v_coupon_code,
    'free_shipping_threshold_paise', coalesce(v_free_threshold, 0),
    'cod_enabled', coalesce(v_cod_enabled, false),
    'item_count', v_item_count
  );
end;
$$;

revoke all on function public._compute_cart_pricing(jsonb, text, citext, boolean) from public;
revoke all on function public._compute_cart_pricing(jsonb, text, citext, boolean) from anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 3. Public read-only quote_cart RPC (service_role only)
-- ─────────────────────────────────────────────────────────────
create or replace function public.quote_cart(
  p_items jsonb,
  p_coupon_code text default null,
  p_customer_email text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email citext := nullif(lower(trim(coalesce(p_customer_email, ''))), '')::citext;
begin
  return public._compute_cart_pricing(p_items, p_coupon_code, v_email, false);
end;
$$;

revoke all on function public.quote_cart(jsonb, text, text) from public;
revoke all on function public.quote_cart(jsonb, text, text) from anon, authenticated;
grant execute on function public.quote_cart(jsonb, text, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 4. Updated create_order using _compute_cart_pricing + quote
--    drift detection (p_expected_total_paise)
-- ─────────────────────────────────────────────────────────────
drop function if exists public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text);

create or replace function public.create_order(
  p_idempotency_key text,
  p_user_id uuid,
  p_guest_token_hash text,
  p_customer jsonb,
  p_address jsonb,
  p_items jsonb,
  p_coupon_code text default null,
  p_expected_total_paise integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_pricing jsonb;
  v_line record;
  v_subtotal integer;
  v_discount integer;
  v_tax integer;
  v_shipping integer;
  v_total integer;
  v_coupon_id uuid;
  v_coupon_code text;
  v_item_count integer;
  v_email citext;
  v_customer_name text;
  v_phone text;
  v_postal_code text;
  v_expires timestamptz := timezone('utc', now()) + interval '15 minutes';
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) < 12 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'order_id', v_existing.id,
      'order_number', v_existing.order_number,
      'total_paise', v_existing.total_paise,
      'subtotal_paise', v_existing.subtotal_paise,
      'discount_paise', v_existing.discount_paise,
      'shipping_paise', v_existing.shipping_paise,
      'tax_paise', v_existing.tax_paise,
      'reservation_expires_at', v_existing.reservation_expires_at,
      'reused', true
    );
  end if;

  v_customer_name := nullif(trim(p_customer->>'name'), '');
  v_email := nullif(lower(trim(p_customer->>'email')), '')::citext;
  v_phone := nullif(trim(p_customer->>'phone'), '');
  if v_customer_name is null or v_email is null or v_phone is null then
    raise exception 'INVALID_CUSTOMER';
  end if;

  v_postal_code := trim(coalesce(p_address->>'postalCode', ''));
  if v_postal_code !~ '^[1-9][0-9]{5}$' then
    raise exception 'INVALID_ADDRESS';
  end if;

  v_pricing := public._compute_cart_pricing(p_items, p_coupon_code, v_email, true);

  v_subtotal := (v_pricing->>'subtotal_paise')::integer;
  v_discount := (v_pricing->>'discount_paise')::integer;
  v_tax := (v_pricing->>'tax_paise')::integer;
  v_shipping := (v_pricing->>'shipping_paise')::integer;
  v_total := (v_pricing->>'total_paise')::integer;
  v_coupon_id := nullif(v_pricing->>'coupon_id', '')::uuid;
  v_coupon_code := nullif(v_pricing->>'coupon_code', '');
  v_item_count := (v_pricing->>'item_count')::integer;

  if p_expected_total_paise is not null and v_total <> p_expected_total_paise then
    raise exception 'QUOTE_CHANGED:%:%', p_expected_total_paise, v_total;
  end if;

  insert into public.orders (
    user_id, guest_access_token_hash, idempotency_key, customer_name, email, phone,
    payment_status, fulfilment_status, subtotal_paise, discount_paise, tax_paise,
    shipping_paise, total_paise, tax_mode, coupon_id, coupon_code, customer_note,
    reservation_expires_at
  ) values (
    p_user_id, p_guest_token_hash, p_idempotency_key, v_customer_name, v_email, v_phone,
    'pending', 'pending_confirmation', v_subtotal, v_discount, v_tax,
    v_shipping, v_total, 'inclusive', v_coupon_id, v_coupon_code, nullif(trim(p_customer->>'note'), ''),
    v_expires
  ) returning * into v_order;

  insert into public.order_addresses (
    order_id, full_name, phone, email, line1, line2, landmark, city, state, postal_code, country
  ) values (
    v_order.id,
    trim(p_address->>'fullName'),
    trim(p_address->>'phone'),
    lower(trim(p_address->>'email'))::citext,
    trim(p_address->>'line1'),
    nullif(trim(p_address->>'line2'), ''),
    nullif(trim(p_address->>'landmark'), ''),
    trim(p_address->>'city'),
    trim(p_address->>'state'),
    v_postal_code,
    'India'
  );

  for v_line in select value from jsonb_array_elements(v_pricing->'lines')
  loop
    insert into public.order_items (
      order_id, product_id, variant_id, product_name, hindi_name, sku, variant_label,
      product_type, image_url, quantity, unit_price_paise, mrp_paise, tax_rate_bps,
      discount_paise, tax_paise, line_total_paise
    ) values (
      v_order.id,
      (v_line.value->>'product_id')::uuid,
      (v_line.value->>'variant_id')::uuid,
      v_line.value->>'product_name',
      v_line.value->>'hindi_name',
      v_line.value->>'sku',
      v_line.value->>'variant_label',
      (v_line.value->>'product_type')::public.product_type,
      nullif(v_line.value->>'image_url', ''),
      (v_line.value->>'quantity')::integer,
      (v_line.value->>'unit_price_paise')::integer,
      (v_line.value->>'mrp_paise')::integer,
      (v_line.value->>'tax_rate_bps')::integer,
      (v_line.value->>'discount_paise')::integer,
      (v_line.value->>'tax_paise')::integer,
      (v_line.value->>'line_subtotal_paise')::integer
    );

    update public.product_variants
      set stock_reserved = stock_reserved + (v_line.value->>'quantity')::integer
      where id = (v_line.value->>'variant_id')::uuid;

    insert into public.stock_reservations (order_id, variant_id, quantity, status, expires_at)
    values (
      v_order.id,
      (v_line.value->>'variant_id')::uuid,
      (v_line.value->>'quantity')::integer,
      'active',
      v_expires
    );
  end loop;

  if v_coupon_id is not null then
    update public.coupons set usage_count = usage_count + 1 where id = v_coupon_id;
    insert into public.coupon_redemptions (
      coupon_id, order_id, user_id, email, discount_paise, status
    ) values (
      v_coupon_id, v_order.id, p_user_id, v_email, v_discount, 'reserved'
    );
  end if;

  insert into public.order_status_history (
    order_id, to_payment_status, to_fulfilment_status, note
  ) values (v_order.id, 'pending', 'pending_confirmation', 'Order created; stock reserved.');

  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'total_paise', v_order.total_paise,
    'subtotal_paise', v_order.subtotal_paise,
    'discount_paise', v_order.discount_paise,
    'shipping_paise', v_order.shipping_paise,
    'tax_paise', v_order.tax_paise,
    'item_count', v_item_count,
    'reservation_expires_at', v_order.reservation_expires_at,
    'reused', false
  );
end;
$$;

revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer) from public;
revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer) from anon, authenticated;
grant execute on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer) to service_role;
