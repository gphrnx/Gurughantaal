-- Phase F4: Shipping & Delivery Configuration
-- Incremental, non-destructive migration.
-- Adds public.shipping_zones, store_settings shipping defaults,
-- _infer_indian_state_from_pin, _resolve_shipping_rule, and updates
-- _compute_cart_pricing, quote_cart, and create_order for server-authoritative
-- PIN/state/weight/threshold/minimum-order shipping calculation.

-- ─────────────────────────────────────────────────────────────
-- 1. store_settings additions (min_order_paise, default_estimated_days)
-- ─────────────────────────────────────────────────────────────
alter table public.store_settings
  add column if not exists min_order_paise integer not null default 0,
  add column if not exists default_estimated_days text;

alter table public.store_settings
  drop constraint if exists settings_min_order_nonnegative;

alter table public.store_settings
  add constraint settings_min_order_nonnegative
  check (min_order_paise >= 0);

-- ─────────────────────────────────────────────────────────────
-- 2. public.shipping_zones table
-- ─────────────────────────────────────────────────────────────
create table if not exists public.shipping_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  active boolean not null default true,
  rule_mode text not null default 'allow' check (rule_mode in ('allow', 'block')),
  priority integer not null default 100 check (priority >= 0 and priority <= 10000),
  states text[] not null default '{}',
  pin_prefixes text[] not null default '{}',
  pin_codes text[] not null default '{}',
  is_default boolean not null default false,
  charge_type text not null default 'flat' check (charge_type in ('flat', 'weight_based')),
  flat_charge_paise integer not null default 0 check (flat_charge_paise >= 0),
  base_charge_paise integer not null default 0 check (base_charge_paise >= 0),
  base_weight_grams integer not null default 500 check (base_weight_grams > 0),
  additional_weight_grams integer not null default 500 check (additional_weight_grams > 0),
  additional_charge_paise integer not null default 0 check (additional_charge_paise >= 0),
  free_shipping_threshold_paise integer check (free_shipping_threshold_paise is null or free_shipping_threshold_paise >= 0),
  min_order_paise integer not null default 0 check (min_order_paise >= 0),
  estimated_days text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint shipping_zones_name_length check (char_length(trim(name)) between 2 and 100)
);

create index if not exists idx_shipping_zones_active_eval
  on public.shipping_zones (active, is_default, priority, created_at);

drop trigger if exists shipping_zones_updated_at on public.shipping_zones;
create trigger shipping_zones_updated_at
  before update on public.shipping_zones
  for each row execute function public.set_updated_at();

alter table public.shipping_zones enable row level security;

revoke all on public.shipping_zones from public;
grant select on public.shipping_zones to anon, authenticated;
grant insert, update, delete on public.shipping_zones to authenticated;

drop policy if exists shipping_zones_public_read on public.shipping_zones;
create policy shipping_zones_public_read on public.shipping_zones
  for select to anon, authenticated
  using (active = true or public.is_staff());

drop policy if exists shipping_zones_admin_insert on public.shipping_zones;
create policy shipping_zones_admin_insert on public.shipping_zones
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists shipping_zones_admin_update on public.shipping_zones;
create policy shipping_zones_admin_update on public.shipping_zones
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists shipping_zones_admin_delete on public.shipping_zones;
create policy shipping_zones_admin_delete on public.shipping_zones
  for delete to authenticated
  using (public.is_admin());

-- ─────────────────────────────────────────────────────────────
-- 3. Indian PIN prefix -> state inference helper (for PIN-only checks)
-- ─────────────────────────────────────────────────────────────
create or replace function public._infer_indian_state_from_pin(p_pin text)
returns text
language plpgsql
immutable
as $$
declare
  v_pin text := trim(coalesce(p_pin, ''));
  v_p2 integer;
  v_p3 integer;
begin
  if v_pin !~ '^[1-9][0-9]{5}$' then
    return null;
  end if;
  v_p2 := substring(v_pin, 1, 2)::integer;
  v_p3 := substring(v_pin, 1, 3)::integer;

  if v_p2 = 11 then return 'Delhi'; end if;
  if v_p2 in (12, 13) then return 'Haryana'; end if;
  if v_p3 = 160 then return 'Chandigarh'; end if;
  if v_p2 in (14, 15, 16) then return 'Punjab'; end if;
  if v_p2 = 17 then return 'Himachal Pradesh'; end if;
  if v_p3 between 194 and 194 then return 'Ladakh'; end if;
  if v_p2 in (18, 19) then return 'Jammu and Kashmir'; end if;
  if v_p3 in (244, 246, 247, 248, 249, 262, 263) then return 'Uttarakhand'; end if;
  if v_p2 between 20 and 28 then return 'Uttar Pradesh'; end if;
  if v_p2 between 30 and 34 then return 'Rajasthan'; end if;
  if v_p3 = 396 then return 'Dadra and Nagar Haveli and Daman and Diu'; end if;
  if v_p2 between 36 and 39 then return 'Gujarat'; end if;
  if v_p3 = 403 then return 'Goa'; end if;
  if v_p2 between 40 and 44 then return 'Maharashtra'; end if;
  if v_p2 between 45 and 48 then return 'Madhya Pradesh'; end if;
  if v_p2 = 49 then return 'Chhattisgarh'; end if;
  if v_p2 = 50 then return 'Telangana'; end if;
  if v_p2 between 51 and 53 then return 'Andhra Pradesh'; end if;
  if v_p2 between 56 and 59 then return 'Karnataka'; end if;
  if v_p3 = 605 then return 'Puducherry'; end if;
  if v_p2 between 60 and 64 then return 'Tamil Nadu'; end if;
  if v_p3 = 682 then return 'Lakshadweep'; end if;
  if v_p2 between 67 and 69 then return 'Kerala'; end if;
  if v_p3 = 737 then return 'Sikkim'; end if;
  if v_p3 = 744 then return 'Andaman and Nicobar Islands'; end if;
  if v_p2 between 70 and 74 then return 'West Bengal'; end if;
  if v_p2 between 75 and 77 then return 'Odisha'; end if;
  if v_p2 = 78 then return 'Assam'; end if;
  if v_p2 between 80 and 85 then return 'Bihar'; end if;
  return null;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 4. Authoritative shipping rule resolver (internal)
-- ─────────────────────────────────────────────────────────────
create or replace function public._resolve_shipping_rule(
  p_postal_code text default null,
  p_state text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pin text := nullif(trim(coalesce(p_postal_code, '')), '');
  v_state text := nullif(lower(trim(coalesce(p_state, ''))), '');
  v_inferred_state text;
  v_settings public.store_settings%rowtype;
  v_active_count integer := 0;
  v_block public.shipping_zones%rowtype;
  v_allow public.shipping_zones%rowtype;
begin
  select * into v_settings from public.store_settings where id = true;

  if v_pin is not null and v_pin !~ '^[1-9][0-9]{5}$' then
    return jsonb_build_object(
      'serviceable', false,
      'reason', 'INVALID_PIN',
      'message', 'Enter a valid six-digit Indian PIN code.',
      'zone_name', null,
      'estimated_days', null,
      'charge_type', 'flat',
      'flat_charge_paise', coalesce(v_settings.flat_shipping_paise, 0),
      'base_charge_paise', 0,
      'base_weight_grams', 500,
      'additional_weight_grams', 500,
      'additional_charge_paise', 0,
      'free_shipping_threshold_paise', coalesce(v_settings.free_shipping_threshold_paise, 0),
      'min_order_paise', coalesce(v_settings.min_order_paise, 0)
    );
  end if;

  if v_state is null and v_pin is not null then
    v_inferred_state := public._infer_indian_state_from_pin(v_pin);
    if v_inferred_state is not null then
      v_state := lower(v_inferred_state);
    end if;
  end if;

  select count(*) into v_active_count
  from public.shipping_zones
  where active = true;

  -- Fallback to store_settings when no active shipping_zones rows exist
  if v_active_count = 0 then
    return jsonb_build_object(
      'serviceable', true,
      'reason', 'STORE_DEFAULT',
      'message', case
        when v_pin is not null then
          case
            when nullif(trim(coalesce(v_settings.default_estimated_days, '')), '') is not null
              then format('Delivery available to %s (est. %s).', v_pin, trim(v_settings.default_estimated_days))
            else format('Delivery available to %s.', v_pin)
          end
        else 'Standard shipping rates apply.'
      end,
      'zone_name', null,
      'estimated_days', nullif(trim(coalesce(v_settings.default_estimated_days, '')), ''),
      'charge_type', 'flat',
      'flat_charge_paise', coalesce(v_settings.flat_shipping_paise, 0),
      'base_charge_paise', 0,
      'base_weight_grams', 500,
      'additional_weight_grams', 500,
      'additional_charge_paise', 0,
      'free_shipping_threshold_paise', coalesce(v_settings.free_shipping_threshold_paise, 0),
      'min_order_paise', coalesce(v_settings.min_order_paise, 0)
    );
  end if;

  -- Step 1: Check block rules first (explicit block always wins)
  if v_pin is not null or v_state is not null then
    select * into v_block
    from public.shipping_zones z
    where z.active = true
      and z.rule_mode = 'block'
      and (
        (v_pin is not null and cardinality(z.pin_codes) > 0 and v_pin = any(z.pin_codes))
        or (v_pin is not null and cardinality(z.pin_prefixes) > 0 and exists (
          select 1 from unnest(z.pin_prefixes) pref
          where length(trim(pref)) > 0 and v_pin like trim(pref) || '%'
        ))
        or (v_state is not null and cardinality(z.states) > 0 and exists (
          select 1 from unnest(z.states) st
          where lower(trim(st)) = v_state
        ))
      )
    order by z.priority asc, z.created_at asc
    limit 1;

    if found then
      return jsonb_build_object(
        'serviceable', false,
        'reason', 'BLOCKED_ZONE',
        'message', case
          when v_pin is not null then format('Delivery is currently unavailable for PIN code %s (%s).', v_pin, v_block.name)
          else format('Delivery is currently unavailable for %s (%s).', initcap(v_state), v_block.name)
        end,
        'zone_name', v_block.name,
        'estimated_days', null,
        'charge_type', v_block.charge_type,
        'flat_charge_paise', 0,
        'base_charge_paise', 0,
        'base_weight_grams', 500,
        'additional_weight_grams', 500,
        'additional_charge_paise', 0,
        'free_shipping_threshold_paise', coalesce(v_settings.free_shipping_threshold_paise, 0),
        'min_order_paise', greatest(coalesce(v_settings.min_order_paise, 0), v_block.min_order_paise)
      );
    end if;
  end if;

  -- Step 2: If neither PIN nor state was supplied yet (e.g. cart page initial load),
  -- return unknown serviceability with store-wide defaults (or default zone if present).
  if v_pin is null and v_state is null then
    select * into v_allow
    from public.shipping_zones z
    where z.active = true
      and z.rule_mode = 'allow'
      and z.is_default = true
    order by z.priority asc, z.created_at asc
    limit 1;

    if found then
      return jsonb_build_object(
        'serviceable', null,
        'reason', 'LOCATION_REQUIRED',
        'message', 'Enter your PIN code or delivery address to confirm serviceability and shipping charges.',
        'zone_name', v_allow.name,
        'estimated_days', coalesce(nullif(trim(coalesce(v_allow.estimated_days, '')), ''), nullif(trim(coalesce(v_settings.default_estimated_days, '')), '')),
        'charge_type', v_allow.charge_type,
        'flat_charge_paise', v_allow.flat_charge_paise,
        'base_charge_paise', v_allow.base_charge_paise,
        'base_weight_grams', v_allow.base_weight_grams,
        'additional_weight_grams', v_allow.additional_weight_grams,
        'additional_charge_paise', v_allow.additional_charge_paise,
        'free_shipping_threshold_paise', coalesce(v_allow.free_shipping_threshold_paise, v_settings.free_shipping_threshold_paise, 0),
        'min_order_paise', greatest(coalesce(v_settings.min_order_paise, 0), v_allow.min_order_paise)
      );
    end if;

    return jsonb_build_object(
      'serviceable', null,
      'reason', 'LOCATION_REQUIRED',
      'message', 'Enter your PIN code or delivery address to confirm serviceability and shipping charges.',
      'zone_name', null,
      'estimated_days', nullif(trim(coalesce(v_settings.default_estimated_days, '')), ''),
      'charge_type', 'flat',
      'flat_charge_paise', coalesce(v_settings.flat_shipping_paise, 0),
      'base_charge_paise', 0,
      'base_weight_grams', 500,
      'additional_weight_grams', 500,
      'additional_charge_paise', 0,
      'free_shipping_threshold_paise', coalesce(v_settings.free_shipping_threshold_paise, 0),
      'min_order_paise', coalesce(v_settings.min_order_paise, 0)
    );
  end if;

  -- Step 3: Match highest-priority allow rule (specific rules before is_default = true)
  select * into v_allow
  from public.shipping_zones z
  where z.active = true
    and z.rule_mode = 'allow'
    and (
      z.is_default = true
      or (v_pin is not null and cardinality(z.pin_codes) > 0 and v_pin = any(z.pin_codes))
      or (v_pin is not null and cardinality(z.pin_prefixes) > 0 and exists (
        select 1 from unnest(z.pin_prefixes) pref
        where length(trim(pref)) > 0 and v_pin like trim(pref) || '%'
      ))
      or (v_state is not null and cardinality(z.states) > 0 and exists (
        select 1 from unnest(z.states) st
        where lower(trim(st)) = v_state
      ))
    )
  order by z.is_default asc, z.priority asc, z.created_at asc
  limit 1;

  if found then
    return jsonb_build_object(
      'serviceable', true,
      'reason', 'MATCHED_ZONE',
      'message', case
        when v_pin is not null and nullif(trim(coalesce(v_allow.estimated_days, v_settings.default_estimated_days, '')), '') is not null
          then format('Delivery available to %s (%s, est. %s).', v_pin, v_allow.name, coalesce(nullif(trim(coalesce(v_allow.estimated_days, '')), ''), trim(v_settings.default_estimated_days)))
        when v_pin is not null
          then format('Delivery available to %s (%s).', v_pin, v_allow.name)
        when nullif(trim(coalesce(v_allow.estimated_days, v_settings.default_estimated_days, '')), '') is not null
          then format('Delivery available (%s, est. %s).', v_allow.name, coalesce(nullif(trim(coalesce(v_allow.estimated_days, '')), ''), trim(v_settings.default_estimated_days)))
        else format('Delivery available (%s).', v_allow.name)
      end,
      'zone_name', v_allow.name,
      'estimated_days', coalesce(nullif(trim(coalesce(v_allow.estimated_days, '')), ''), nullif(trim(coalesce(v_settings.default_estimated_days, '')), '')),
      'charge_type', v_allow.charge_type,
      'flat_charge_paise', v_allow.flat_charge_paise,
      'base_charge_paise', v_allow.base_charge_paise,
      'base_weight_grams', v_allow.base_weight_grams,
      'additional_weight_grams', v_allow.additional_weight_grams,
      'additional_charge_paise', v_allow.additional_charge_paise,
      'free_shipping_threshold_paise', coalesce(v_allow.free_shipping_threshold_paise, v_settings.free_shipping_threshold_paise, 0),
      'min_order_paise', greatest(coalesce(v_settings.min_order_paise, 0), v_allow.min_order_paise)
    );
  end if;

  return jsonb_build_object(
    'serviceable', false,
    'reason', 'NOT_SERVICEABLE',
    'message', case
      when v_pin is not null then format('Delivery is not available for PIN code %s.', v_pin)
      else format('Delivery is not available for %s.', initcap(v_state))
    end,
    'zone_name', null,
    'estimated_days', null,
    'charge_type', 'flat',
    'flat_charge_paise', 0,
    'base_charge_paise', 0,
    'base_weight_grams', 500,
    'additional_weight_grams', 500,
    'additional_charge_paise', 0,
    'free_shipping_threshold_paise', coalesce(v_settings.free_shipping_threshold_paise, 0),
    'min_order_paise', coalesce(v_settings.min_order_paise, 0)
  );
end;
$$;

revoke all on function public._resolve_shipping_rule(text, text) from public;
revoke all on function public._resolve_shipping_rule(text, text) from anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 5. Updated _compute_cart_pricing with p_postal_code & p_state
-- ─────────────────────────────────────────────────────────────
drop function if exists public._compute_cart_pricing(jsonb, text, citext, boolean);

create or replace function public._compute_cart_pricing(
  p_items jsonb,
  p_coupon_code text default null,
  p_customer_email citext default null,
  p_lock boolean default false,
  p_postal_code text default null,
  p_state text default null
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
  v_base_shipping integer := 0;
  v_total_big bigint := 0;
  v_total integer := 0;
  v_tax_total integer := 0;
  v_item_count integer := 0;
  v_total_weight_grams integer := 0;
  v_coupon public.coupons%rowtype;
  v_coupon_id uuid := null;
  v_coupon_code text := null;
  v_coupon_uses integer := 0;
  v_has_product_scope boolean := false;
  v_has_category_scope boolean := false;
  v_line_eligible boolean := false;
  v_cod_enabled boolean := false;
  v_now timestamptz := timezone('utc', now());
  v_base_sum bigint := 0;
  v_remainder integer := 0;
  v_item_discount integer;
  v_taxable_gross bigint;
  v_line_tax integer;
  v_max_int constant bigint := 2147483647;
  v_ship jsonb;
  v_ship_serviceable boolean;
  v_free_threshold integer := 0;
  v_min_order_paise integer := 0;
  v_post_discount_subtotal bigint := 0;
  v_free_remaining integer := 0;
  v_min_order_met boolean := true;
  v_extra_grams integer := 0;
  v_extra_slabs integer := 0;
  v_base_weight integer := 500;
  v_add_weight integer := 500;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'TOO_MANY_LINES';
  end if;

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
    v_total_weight_grams := v_total_weight_grams + (coalesce(v_variant.weight_grams, 0) * v_item.quantity);

    v_raw_lines := v_raw_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.product_id,
      'category_id', v_variant.product_category_id,
      'product_slug', v_variant.product_slug,
      'quantity', v_item.quantity,
      'unit_price_paise', v_variant.price_paise,
      'mrp_paise', v_variant.mrp_paise,
      'tax_rate_bps', v_variant.tax_rate_bps,
      'weight_grams', coalesce(v_variant.weight_grams, 0),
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

  select cod_enabled into v_cod_enabled
  from public.store_settings where id = true;

  v_ship := public._resolve_shipping_rule(p_postal_code, p_state);
  v_ship_serviceable := case
    when v_ship->>'serviceable' = 'true' then true
    when v_ship->>'serviceable' = 'false' then false
    else null
  end;
  v_free_threshold := coalesce((v_ship->>'free_shipping_threshold_paise')::integer, 0);
  v_min_order_paise := coalesce((v_ship->>'min_order_paise')::integer, 0);
  v_post_discount_subtotal := v_subtotal_big - v_discount::bigint;
  v_min_order_met := v_post_discount_subtotal >= v_min_order_paise;

  if v_ship_serviceable is false then
    v_base_shipping := 0;
    v_shipping := 0;
  else
    if coalesce(v_ship->>'charge_type', 'flat') = 'weight_based' then
      v_base_weight := greatest(1, coalesce((v_ship->>'base_weight_grams')::integer, 500));
      v_add_weight := greatest(1, coalesce((v_ship->>'additional_weight_grams')::integer, 500));
      if v_total_weight_grams <= v_base_weight then
        v_base_shipping := coalesce((v_ship->>'base_charge_paise')::integer, 0);
      else
        v_extra_grams := v_total_weight_grams - v_base_weight;
        v_extra_slabs := ceil(v_extra_grams::numeric / v_add_weight::numeric)::integer;
        v_base_shipping := coalesce((v_ship->>'base_charge_paise')::integer, 0)
          + (v_extra_slabs * coalesce((v_ship->>'additional_charge_paise')::integer, 0));
      end if;
    else
      v_base_shipping := coalesce((v_ship->>'flat_charge_paise')::integer, 0);
    end if;

    if v_free_threshold > 0 and v_post_discount_subtotal >= v_free_threshold then
      v_shipping := 0;
    else
      v_shipping := v_base_shipping;
    end if;
  end if;

  if v_free_threshold > 0 and v_post_discount_subtotal < v_free_threshold then
    v_free_remaining := (v_free_threshold - v_post_discount_subtotal)::integer;
  else
    v_free_remaining := 0;
  end if;

  v_total_big := v_post_discount_subtotal + v_shipping::bigint;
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
    'base_shipping_paise', v_base_shipping,
    'total_paise', v_total,
    'coupon_id', v_coupon_id,
    'coupon_code', v_coupon_code,
    'free_shipping_threshold_paise', v_free_threshold,
    'free_shipping_remaining_paise', v_free_remaining,
    'total_weight_grams', v_total_weight_grams,
    'shipping_serviceable', v_ship_serviceable,
    'shipping_zone_name', v_ship->>'zone_name',
    'shipping_estimated_days', v_ship->>'estimated_days',
    'shipping_charge_type', v_ship->>'charge_type',
    'shipping_message', v_ship->>'message',
    'shipping_min_order_paise', v_min_order_paise,
    'shipping_min_order_met', v_min_order_met,
    'cod_enabled', coalesce(v_cod_enabled, false),
    'item_count', v_item_count
  );
end;
$$;

revoke all on function public._compute_cart_pricing(jsonb, text, citext, boolean, text, text) from public;
revoke all on function public._compute_cart_pricing(jsonb, text, citext, boolean, text, text) from anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 6. Updated quote_cart RPC with optional postalCode & state
-- ─────────────────────────────────────────────────────────────
drop function if exists public.quote_cart(jsonb, text, text);

create or replace function public.quote_cart(
  p_items jsonb,
  p_coupon_code text default null,
  p_customer_email text default null,
  p_postal_code text default null,
  p_state text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email citext := nullif(lower(trim(coalesce(p_customer_email, ''))), '')::citext;
begin
  return public._compute_cart_pricing(p_items, p_coupon_code, v_email, false, p_postal_code, p_state);
end;
$$;

revoke all on function public.quote_cart(jsonb, text, text, text, text) from public;
revoke all on function public.quote_cart(jsonb, text, text, text, text) from anon, authenticated;
grant execute on function public.quote_cart(jsonb, text, text, text, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 7. Updated create_order enforcing shipping serviceability & min order
-- ─────────────────────────────────────────────────────────────
create or replace function public.create_order(
  p_idempotency_key text,
  p_user_id uuid,
  p_guest_token_hash text,
  p_customer jsonb,
  p_address jsonb,
  p_items jsonb,
  p_coupon_code text default null,
  p_expected_total_paise integer default null,
  p_guest_session_hash text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders%rowtype;
  v_idem public.checkout_idempotency%rowtype;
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
  v_now timestamptz := timezone('utc', now());
  v_expires timestamptz := v_now + interval '30 minutes';
  v_email citext := lower(trim(coalesce(p_customer->>'email', '')));
  v_customer_name text := trim(coalesce(p_customer->>'name', ''));
  v_phone text := trim(coalesce(p_customer->>'phone', ''));
  v_postal_code text := trim(coalesce(p_address->>'postalCode', ''));
  v_state text := trim(coalesce(p_address->>'state', ''));
  v_actor_key text;
  v_request_hash text;
  v_norm_items jsonb;
begin
  if length(trim(coalesce(p_idempotency_key, ''))) < 8 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
  end if;
  if length(v_customer_name) < 2 or length(v_email) < 5 or length(v_phone) < 10 then
    raise exception 'INVALID_CUSTOMER';
  end if;
  if v_postal_code !~ '^[1-9][0-9]{5}$' then
    raise exception 'INVALID_ADDRESS';
  end if;
  if length(trim(coalesce(p_address->>'fullName', ''))) < 2
     or length(trim(coalesce(p_address->>'line1', ''))) < 5
     or length(trim(coalesce(p_address->>'city', ''))) < 2
     or length(v_state) < 2 then
    raise exception 'INVALID_ADDRESS';
  end if;
  if p_user_id is null and length(trim(coalesce(p_guest_session_hash, ''))) < 32 then
    raise exception 'GUEST_SESSION_REQUIRED';
  end if;

  v_actor_key := case
    when p_user_id is not null then 'user:' || p_user_id::text
    else 'guest:' || trim(p_guest_session_hash)
  end;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'variantId', (elem->>'variantId')::uuid,
      'quantity', sum_qty
    ) order by (elem->>'variantId')::uuid asc
  ), '[]'::jsonb)
  into v_norm_items
  from (
    select value as elem,
           sum((value->>'quantity')::integer)::integer as sum_qty
    from jsonb_array_elements(p_items)
    group by value->>'variantId', value
  ) s;

  v_request_hash := encode(
    extensions.digest(
      convert_to(
        jsonb_build_object(
          'actor', v_actor_key,
          'items', (
            select coalesce(jsonb_agg(jsonb_build_object('v', vid, 'q', qty) order by vid), '[]'::jsonb)
            from (
              select (value->>'variantId')::uuid as vid, sum((value->>'quantity')::integer)::integer as qty
              from jsonb_array_elements(p_items)
              group by 1
            ) agg
          ),
          'coupon', coalesce(upper(nullif(trim(coalesce(p_coupon_code, '')), '')), ''),
          'email', v_email::text,
          'phone', v_phone,
          'postalCode', v_postal_code,
          'line1', trim(coalesce(p_address->>'line1', '')),
          'city', trim(coalesce(p_address->>'city', '')),
          'state', v_state
        )::text,
        'utf8'
      ),
      'sha256'
    ),
    'hex'
  );

  insert into public.checkout_idempotency (
    idempotency_key, actor_key, request_hash, status
  ) values (
    p_idempotency_key, v_actor_key, v_request_hash, 'in_progress'
  )
  on conflict (idempotency_key) do nothing;

  select * into v_idem
  from public.checkout_idempotency
  where idempotency_key = p_idempotency_key
  for update;

  if v_idem.actor_key <> v_actor_key then
    raise exception 'IDEMPOTENCY_ACTOR_MISMATCH';
  end if;

  if v_idem.request_hash <> v_request_hash then
    raise exception 'IDEMPOTENCY_CONFLICT';
  end if;

  if v_idem.status = 'completed' and v_idem.order_id is not null then
    select * into v_existing from public.orders where id = v_idem.order_id;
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
  end if;

  select * into v_existing from public.orders where idempotency_key = p_idempotency_key;
  if found then
    if (p_user_id is not null and v_existing.user_id is distinct from p_user_id)
       or (p_user_id is null and v_existing.user_id is not null) then
      raise exception 'IDEMPOTENCY_ACTOR_MISMATCH';
    end if;

    update public.checkout_idempotency
      set status = 'completed',
          order_id = v_existing.id,
          updated_at = timezone('utc', now())
      where idempotency_key = p_idempotency_key;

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

  v_pricing := public._compute_cart_pricing(p_items, p_coupon_code, v_email, true, v_postal_code, v_state);

  if (v_pricing->>'shipping_serviceable') = 'false' then
    raise exception 'SHIPPING_NOT_SERVICEABLE:%', coalesce(v_pricing->>'shipping_message', '');
  end if;

  if (v_pricing->>'shipping_min_order_met')::boolean = false then
    raise exception 'SHIPPING_MIN_ORDER_NOT_MET:%', coalesce(v_pricing->>'shipping_min_order_paise', '0');
  end if;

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
    user_id, guest_access_token_hash, guest_session_hash, idempotency_key,
    customer_name, email, phone, payment_status, fulfilment_status,
    subtotal_paise, discount_paise, tax_paise, shipping_paise, total_paise,
    tax_mode, coupon_id, coupon_code, customer_note, reservation_expires_at
  ) values (
    p_user_id, p_guest_token_hash, nullif(trim(p_guest_session_hash), ''), p_idempotency_key,
    v_customer_name, v_email, v_phone, 'pending', 'pending_confirmation',
    v_subtotal, v_discount, v_tax, v_shipping, v_total,
    'inclusive', v_coupon_id, v_coupon_code, nullif(trim(p_customer->>'note'), ''), v_expires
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
    v_state,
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
      v_line.value->>'image_url',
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

    insert into public.stock_reservations (
      order_id, variant_id, quantity, expires_at
    ) values (
      v_order.id,
      (v_line.value->>'variant_id')::uuid,
      (v_line.value->>'quantity')::integer,
      v_expires
    );
  end loop;

  if v_coupon_id is not null and v_discount > 0 then
    update public.coupons
      set usage_count = usage_count + 1
      where id = v_coupon_id;

    insert into public.coupon_redemptions (
      coupon_id, order_id, user_id, email, discount_paise, status
    ) values (
      v_coupon_id, v_order.id, p_user_id, v_email, v_discount, 'reserved'
    );
  end if;

  update public.checkout_idempotency
    set status = 'completed',
        order_id = v_order.id,
        updated_at = timezone('utc', now())
    where idempotency_key = p_idempotency_key;

  return jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'total_paise', v_order.total_paise,
    'subtotal_paise', v_order.subtotal_paise,
    'discount_paise', v_order.discount_paise,
    'shipping_paise', v_order.shipping_paise,
    'tax_paise', v_order.tax_paise,
    'reservation_expires_at', v_order.reservation_expires_at,
    'reused', false
  );
end;
$$;

revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) from public;
revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) from anon, authenticated;
grant execute on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 8. Public PIN serviceability check RPC (service_role only)
-- ─────────────────────────────────────────────────────────────
create or replace function public.check_shipping_serviceability(
  p_postal_code text,
  p_state text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public._resolve_shipping_rule(p_postal_code, p_state);
end;
$$;

revoke all on function public.check_shipping_serviceability(text, text) from public;
revoke all on function public.check_shipping_serviceability(text, text) from anon, authenticated;
grant execute on function public.check_shipping_serviceability(text, text) to service_role;
