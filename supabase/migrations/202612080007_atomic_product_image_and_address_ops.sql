-- Phase 2D: Atomic product creation, image position swap, and default address RPCs

-- ─────────────────────────────────────────────────────────────
-- 1. Atomic product + initial variant creation (staff)
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_create_product_with_variant(
  p_fragrance_id uuid,
  p_category_id uuid,
  p_slug text,
  p_short_description text,
  p_product_type public.product_type,
  p_sku text,
  p_pack_label text,
  p_mrp_paise integer,
  p_price_paise integer,
  p_tax_rate_bps integer default 1200
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_id uuid;
  v_slug text;
  v_sku text;
  v_pack_label text;
  v_tax_bps integer;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_fragrance_id is null then
    raise exception 'INVALID_FRAGRANCE';
  end if;

  v_slug := lower(trim(coalesce(p_slug, '')));
  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'INVALID_SLUG';
  end if;

  v_sku := upper(trim(coalesce(p_sku, '')));
  if char_length(v_sku) = 0 then
    raise exception 'INVALID_SKU';
  end if;

  v_pack_label := coalesce(nullif(trim(p_pack_label), ''), 'Pack');
  if p_mrp_paise is null or p_price_paise is null or p_mrp_paise < 0 or p_price_paise < 0 or p_price_paise > p_mrp_paise then
    raise exception 'INVALID_VARIANT_PRICING';
  end if;

  v_tax_bps := greatest(0, least(5000, coalesce(p_tax_rate_bps, 1200)));

  insert into public.products (
    fragrance_id, category_id, slug, short_description, product_type, status, created_by
  ) values (
    p_fragrance_id, p_category_id, v_slug, nullif(trim(p_short_description), ''),
    p_product_type, 'draft', auth.uid()
  )
  returning id into v_product_id;

  insert into public.product_variants (
    product_id, sku, pack_label, mrp_paise, price_paise, tax_rate_bps,
    stock_available, stock_reserved, active, position
  ) values (
    v_product_id, v_sku, v_pack_label, p_mrp_paise, p_price_paise, v_tax_bps,
    0, 0, false, 0
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'product.created', 'product', v_product_id::text, null,
    jsonb_build_object(
      'slug', v_slug,
      'fragrance_id', p_fragrance_id,
      'category_id', p_category_id,
      'initial_sku', v_sku
    )
  );

  return v_product_id;
end;
$$;

revoke all on function public.admin_create_product_with_variant(uuid, uuid, text, text, public.product_type, text, text, integer, integer, integer) from public;
revoke all on function public.admin_create_product_with_variant(uuid, uuid, text, text, public.product_type, text, text, integer, integer, integer) from anon;
grant execute on function public.admin_create_product_with_variant(uuid, uuid, text, text, public.product_type, text, text, integer, integer, integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. Atomic product image position swap (staff) + non-negative check
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_swap_product_image_positions(
  p_product_id uuid,
  p_image_id uuid,
  p_direction integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_images record;
  v_ids uuid[] := '{}';
  v_positions integer[] := '{}';
  v_idx integer := 0;
  v_target_idx integer := 0;
  v_i integer := 0;
  v_temp_pos integer;
  v_current_id uuid;
  v_current_pos integer;
  v_neighbour_id uuid;
  v_neighbour_pos integer;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_product_id is null or p_image_id is null then
    raise exception 'INVALID_IMAGE_SWAP';
  end if;

  if p_direction not in (-1, 1) then
    raise exception 'INVALID_DIRECTION';
  end if;

  -- Lock all images for this product in deterministic order to serialize concurrent swaps
  for v_images in
    select id, position
    from public.product_images
    where product_id = p_product_id
    order by position asc, id asc
    for update
  loop
    v_i := v_i + 1;
    v_ids := array_append(v_ids, v_images.id);
    v_positions := array_append(v_positions, v_images.position);
    if v_images.id = p_image_id then
      v_idx := v_i;
    end if;
  end loop;

  if v_idx = 0 then
    raise exception 'IMAGE_NOT_FOUND';
  end if;

  v_target_idx := v_idx + p_direction;
  if v_target_idx < 1 or v_target_idx > array_length(v_ids, 1) then
    return jsonb_build_object('moved', false, 'reason', 'BOUNDARY');
  end if;

  v_current_id := v_ids[v_idx];
  v_current_pos := v_positions[v_idx];
  v_neighbour_id := v_ids[v_target_idx];
  v_neighbour_pos := v_positions[v_target_idx];

  -- Use a non-negative temporary slot above max(position) so CHECK (position >= 0) holds
  v_temp_pos := v_positions[array_length(v_positions, 1)] + 1000;

  update public.product_images set position = v_temp_pos where id = v_current_id;
  update public.product_images set position = v_current_pos where id = v_neighbour_id;
  update public.product_images set position = v_neighbour_pos where id = v_current_id;

  return jsonb_build_object(
    'moved', true,
    'image_id', v_current_id,
    'new_position', v_neighbour_pos,
    'swapped_with', v_neighbour_id
  );
end;
$$;

revoke all on function public.admin_swap_product_image_positions(uuid, uuid, integer) from public;
revoke all on function public.admin_swap_product_image_positions(uuid, uuid, integer) from anon;
grant execute on function public.admin_swap_product_image_positions(uuid, uuid, integer) to authenticated;

-- Repair any legacy negative positions if present (none expected) before adding CHECK
update public.product_images
  set position = 0
  where position < 0
    and not exists (
      select 1 from public.product_images p2
      where p2.product_id = public.product_images.product_id and p2.position = 0
    );

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'product_images_position_nonnegative'
      and conrelid = 'public.product_images'::regclass
  ) then
    alter table public.product_images
      add constraint product_images_position_nonnegative
      check (position >= 0) not valid;
    alter table public.product_images
      validate constraint product_images_position_nonnegative;
  end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- 3. Atomic default address selection (customer)
-- ─────────────────────────────────────────────────────────────
create or replace function public.set_default_address(
  p_address_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target_id uuid;
begin
  if v_uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  if p_address_id is null then
    raise exception 'INVALID_ADDRESS';
  end if;

  -- Serialize all default-address mutations for this customer
  perform 1
    from public.addresses
    where user_id = v_uid
    order by id asc
    for update;

  select id into v_target_id
    from public.addresses
    where id = p_address_id and user_id = v_uid;

  if not found then
    raise exception 'ADDRESS_NOT_FOUND';
  end if;

  update public.addresses
    set is_default = false
    where user_id = v_uid and is_default = true and id <> v_target_id;

  update public.addresses
    set is_default = true
    where id = v_target_id and user_id = v_uid;

  return v_target_id;
end;
$$;

revoke all on function public.set_default_address(uuid) from public;
revoke all on function public.set_default_address(uuid) from anon;
grant execute on function public.set_default_address(uuid) to authenticated;
