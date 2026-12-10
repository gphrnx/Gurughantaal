-- Phase 2A: Canonical transaction locking order hardening
--
-- Canonical lock hierarchy for all existing-order mutations:
--   1. public.orders
--   2. public.payments (ordered by id)
--   3. public.stock_reservations (ordered by variant_id)
--   4. public.product_variants (ordered by variant_id / id)
--   5. public.coupon_redemptions
--   6. public.coupons (via trigger or explicit FOR UPDATE)
--
-- For new order creation (create_order):
--   1. public.product_variants (ordered by variant_id)
--   2. public.coupons
--   3. New public.orders, order_items, stock_reservations, coupon_redemptions

alter table public.orders
  add column if not exists cancellation_source text;

-- ─────────────────────────────────────────────────────────────
-- create_order: deterministic variant_id lock ordering
-- ─────────────────────────────────────────────────────────────
create or replace function public.create_order(
  p_idempotency_key text,
  p_user_id uuid,
  p_guest_token_hash text,
  p_customer jsonb,
  p_address jsonb,
  p_items jsonb,
  p_coupon_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_item record;
  v_variant record;
  v_lines jsonb := '[]'::jsonb;
  v_line record;
  v_subtotal integer := 0;
  v_discount integer := 0;
  v_shipping integer := 0;
  v_total integer := 0;
  v_coupon public.coupons%rowtype;
  v_coupon_id uuid := null;
  v_coupon_code text := null;
  v_email citext;
  v_customer_name text;
  v_phone text;
  v_flat_shipping integer := 0;
  v_free_threshold integer := 0;
  v_expires timestamptz := timezone('utc', now()) + interval '15 minutes';
  v_line_tax integer;
  v_item_count integer := 0;
  v_coupon_uses integer := 0;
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
      'reservation_expires_at', v_existing.reservation_expires_at,
      'reused', true
    );
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'EMPTY_CART';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'TOO_MANY_LINES';
  end if;

  v_customer_name := nullif(trim(p_customer->>'name'), '');
  v_email := nullif(lower(trim(p_customer->>'email')), '')::citext;
  v_phone := nullif(trim(p_customer->>'phone'), '');
  if v_customer_name is null or v_email is null or v_phone is null then
    raise exception 'INVALID_CUSTOMER';
  end if;

  -- Lock product_variants in deterministic variant_id order regardless of
  -- client-submitted item order to prevent multi-item checkout deadlocks.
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

    select v.*, p.status as product_status, p.slug as product_slug,
           p.featured as product_featured, p.fragrance_id, p.product_type as product_type,
           f.english_name, f.hindi_name, f.image_url as fragrance_image
      into v_variant
    from public.product_variants v
    join public.products p on p.id = v.product_id
    join public.fragrances f on f.id = p.fragrance_id
    where v.id = v_item.variant_id
    for update of v;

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

    v_line_tax := round(
      (v_variant.price_paise::numeric * v_item.quantity * v_variant.tax_rate_bps)
      / (10000 + v_variant.tax_rate_bps)
    )::integer;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.product_id,
      'quantity', v_item.quantity,
      'unit_price_paise', v_variant.price_paise,
      'mrp_paise', v_variant.mrp_paise,
      'tax_rate_bps', v_variant.tax_rate_bps,
      'tax_paise', v_line_tax,
      'product_name', v_variant.english_name,
      'hindi_name', v_variant.hindi_name,
      'sku', v_variant.sku,
      'variant_label', v_variant.pack_label,
      'image_url', coalesce(v_variant.fragrance_image, ''),
      'product_type', v_variant.product_type
    ));

    v_subtotal := v_subtotal + (v_variant.price_paise * v_item.quantity);
    v_item_count := v_item_count + v_item.quantity;
  end loop;

  if v_subtotal <= 0 then
    raise exception 'EMPTY_CART';
  end if;

  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons
      where code = upper(trim(p_coupon_code)) and active = true
      for update;

    if not found then
      raise exception 'COUPON_INVALID';
    end if;
    if v_coupon.starts_at > timezone('utc', now()) then
      raise exception 'COUPON_NOT_STARTED';
    end if;
    if v_coupon.expires_at is not null and v_coupon.expires_at <= timezone('utc', now()) then
      raise exception 'COUPON_EXPIRED';
    end if;
    if v_coupon.usage_limit is not null and v_coupon.usage_count >= v_coupon.usage_limit then
      raise exception 'COUPON_EXHAUSTED';
    end if;
    if v_subtotal < v_coupon.minimum_order_paise then
      raise exception 'COUPON_MINIMUM_NOT_MET';
    end if;

    select count(*) into v_coupon_uses
    from public.coupon_redemptions
    where coupon_id = v_coupon.id
      and email = v_email
      and status in ('reserved', 'applied');
    if v_coupon_uses >= v_coupon.per_customer_limit then
      raise exception 'COUPON_PER_CUSTOMER_LIMIT';
    end if;

    if v_coupon.discount_type = 'percentage' then
      v_discount := floor(v_subtotal::numeric * v_coupon.discount_value / 10000)::integer;
    else
      v_discount := v_coupon.discount_value;
    end if;

    if v_coupon.max_discount_paise is not null then
      v_discount := least(v_discount, v_coupon.max_discount_paise);
    end if;
    v_discount := least(v_discount, v_subtotal);
    v_coupon_id := v_coupon.id;
    v_coupon_code := v_coupon.code;
  end if;

  select flat_shipping_paise, free_shipping_threshold_paise
    into v_flat_shipping, v_free_threshold
  from public.store_settings where id = true;

  if v_free_threshold > 0 and (v_subtotal - v_discount) >= v_free_threshold then
    v_shipping := 0;
  else
    v_shipping := coalesce(v_flat_shipping, 0);
  end if;

  v_total := v_subtotal - v_discount + v_shipping;

  insert into public.orders (
    user_id, guest_access_token_hash, idempotency_key, customer_name, email, phone,
    payment_status, fulfilment_status, subtotal_paise, discount_paise, tax_paise,
    shipping_paise, total_paise, coupon_id, coupon_code, customer_note,
    reservation_expires_at
  ) values (
    p_user_id, p_guest_token_hash, p_idempotency_key, v_customer_name, v_email, v_phone,
    'pending', 'pending_confirmation', v_subtotal, v_discount,
    (select coalesce(sum((elem.value->>'tax_paise')::integer), 0) from jsonb_array_elements(v_lines) elem),
    v_shipping, v_total, v_coupon_id, v_coupon_code, nullif(trim(p_customer->>'note'), ''),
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
    trim(p_address->>'postalCode'),
    'India'
  );

  for v_line in select value from jsonb_array_elements(v_lines)
  loop
    insert into public.order_items (
      order_id, product_id, variant_id, product_name, hindi_name, sku, variant_label,
      product_type, image_url, quantity, unit_price_paise, mrp_paise, tax_rate_bps,
      tax_paise, line_total_paise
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
      (v_line.value->>'tax_paise')::integer,
      (v_line.value->>'unit_price_paise')::integer * (v_line.value->>'quantity')::integer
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

revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text) from public;
revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text) from anon, authenticated;
grant execute on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- mark_payment_failed: canonical lock order (orders -> payments ->
-- stock_reservations -> product_variants -> coupon_redemptions -> coupons)
-- ─────────────────────────────────────────────────────────────
create or replace function public.mark_payment_failed(
  p_provider_order_id text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_res public.stock_reservations%rowtype;
begin
  select order_id into v_order_id
    from public.payments
    where provider_order_id = p_provider_order_id;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  -- 2. Lock payments
  select * into v_payment from public.payments
    where provider_order_id = p_provider_order_id
    for update;

  if v_payment.status in ('paid', 'partially_refunded', 'refunded') then
    return jsonb_build_object('order_number', v_order.order_number, 'already_paid', true);
  end if;

  update public.payments
    set status = 'failed', failed_at = coalesce(failed_at, timezone('utc', now())),
        error_description = coalesce(p_reason, error_description)
    where id = v_payment.id;

  -- 3. Lock stock_reservations ordered by variant_id, then 4. product_variants
  for v_res in
    select * from public.stock_reservations
    where order_id = v_order.id and status = 'active'
    order by variant_id asc
    for update
  loop
    perform 1 from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id;

    update public.stock_reservations
      set status = 'released', released_at = timezone('utc', now())
      where id = v_res.id;
  end loop;

  update public.orders
    set payment_status = 'failed',
        fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, timezone('utc', now())),
        cancellation_source = coalesce(cancellation_source, 'payment_failed')
    where id = v_order.id
    returning * into v_order;

  -- 5 & 6. coupon_redemptions -> coupons (via trigger)
  update public.coupon_redemptions
    set status = 'released', released_at = timezone('utc', now())
    where order_id = v_order.id and status = 'reserved';

  return jsonb_build_object('order_number', v_order.order_number, 'already_paid', false);
end;
$$;

revoke all on function public.mark_payment_failed(text, text) from public;
revoke all on function public.mark_payment_failed(text, text) from anon, authenticated;
grant execute on function public.mark_payment_failed(text, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- release_expired_reservations: canonical lock order
-- Locks orders first with SKIP LOCKED, then stock_reservations &
-- product_variants in variant_id order.
-- ─────────────────────────────────────────────────────────────
create or replace function public.release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
  v_count integer := 0;
  v_now timestamptz := timezone('utc', now());
begin
  for v_order in
    select o.*
    from public.orders o
    where o.id in (
      select distinct sr.order_id
      from public.stock_reservations sr
      where sr.status = 'active' and sr.expires_at <= v_now
    )
    order by o.id asc
    for update of o skip locked
  loop
    -- Lock all expired active reservations for this order in variant_id order
    for v_res in
      select * from public.stock_reservations
      where order_id = v_order.id
        and status = 'active'
        and expires_at <= v_now
      order by variant_id asc
      for update
    loop
      perform 1 from public.product_variants where id = v_res.variant_id for update;

      update public.product_variants
        set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
        where id = v_res.variant_id;

      update public.stock_reservations
        set status = 'expired', released_at = v_now
        where id = v_res.id;

      v_count := v_count + 1;
    end loop;

    update public.orders
      set fulfilment_status = 'cancelled',
          cancelled_at = coalesce(cancelled_at, v_now),
          cancellation_source = coalesce(cancellation_source, 'reservation_expired')
      where id = v_order.id
        and payment_status = 'pending'
        and fulfilment_status not in ('cancelled', 'delivered');

    update public.coupon_redemptions
      set status = 'released', released_at = v_now
      where order_id = v_order.id and status = 'reserved';
  end loop;

  return v_count;
end;
$$;

revoke all on function public.release_expired_reservations() from public;
revoke all on function public.release_expired_reservations() from anon, authenticated;
grant execute on function public.release_expired_reservations() to service_role;

-- ─────────────────────────────────────────────────────────────
-- cancel_unpaid_order: canonical lock order
-- ─────────────────────────────────────────────────────────────
create or replace function public.cancel_unpaid_order(
  p_order_id uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
begin
  -- 1. Lock orders
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    return false;
  end if;
  if v_order.payment_status in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'ORDER_ALREADY_PAID';
  end if;

  -- 2. Lock payments (ordered by id)
  perform 1 from public.payments
    where order_id = p_order_id and status = 'pending'
    order by id asc
    for update;

  update public.payments
    set status = 'failed', failed_at = coalesce(failed_at, timezone('utc', now())),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

  -- 3 & 4. Lock stock_reservations & product_variants in variant_id order
  for v_res in
    select * from public.stock_reservations
    where order_id = p_order_id and status = 'active'
    order by variant_id asc
    for update
  loop
    perform 1 from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id;

    update public.stock_reservations
      set status = 'released', released_at = timezone('utc', now())
      where id = v_res.id;
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, timezone('utc', now())),
        cancellation_source = coalesce(cancellation_source, 'customer'),
        payment_status = case when payment_status = 'pending' then 'failed' else payment_status end
    where id = p_order_id;

  -- 5 & 6. coupon_redemptions -> coupons
  update public.coupon_redemptions
    set status = 'released', released_at = timezone('utc', now())
    where order_id = p_order_id and status = 'reserved';

  return true;
end;
$$;

revoke all on function public.cancel_unpaid_order(uuid, text) from public;
revoke all on function public.cancel_unpaid_order(uuid, text) from anon, authenticated;
grant execute on function public.cancel_unpaid_order(uuid, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- admin_cancel_order: canonical lock order
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_cancel_order(
  p_order_id uuid,
  p_reason text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
  v_stock_after integer;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;
  if v_order.payment_status in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'ORDER_ALREADY_PAID';
  end if;
  if v_order.fulfilment_status = 'cancelled' then
    return true;
  end if;

  -- 2. Lock payments (ordered by id)
  perform 1 from public.payments
    where order_id = p_order_id and status = 'pending'
    order by id asc
    for update;

  update public.payments
    set status = 'failed', failed_at = coalesce(failed_at, timezone('utc', now())),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

  -- 3 & 4. Lock stock_reservations & product_variants in variant_id order
  for v_res in
    select * from public.stock_reservations
    where order_id = p_order_id and status = 'active'
    order by variant_id asc
    for update
  loop
    perform 1 from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning greatest(0, stock_available) into v_stock_after;

    update public.stock_reservations
      set status = 'released', released_at = timezone('utc', now())
      where id = v_res.id;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note, stock_after, created_by
    ) values (
      v_res.variant_id, v_res.quantity, 'reservation_release', 'order', p_order_id,
      'Reservation released by admin cancellation', v_stock_after, auth.uid()
    );
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, timezone('utc', now())),
        cancellation_source = 'admin',
        payment_status = case when payment_status = 'pending' then 'failed' else payment_status end
    where id = p_order_id;

  if p_reason is not null and length(trim(p_reason)) > 0 then
    update public.order_status_history
      set note = left(trim(p_reason), 1000)
      where id = (
        select id from public.order_status_history
        where order_id = p_order_id
        order by created_at desc
        limit 1
      );
  end if;

  -- 5 & 6. coupon_redemptions -> coupons
  update public.coupon_redemptions
    set status = 'released', released_at = timezone('utc', now())
    where order_id = p_order_id and status = 'reserved';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'order.cancelled', 'order', p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status, 'fulfilment_status', v_order.fulfilment_status),
    jsonb_build_object('payment_status', case when v_order.payment_status = 'pending' then 'failed' else v_order.payment_status end,
                       'fulfilment_status', 'cancelled', 'reason', p_reason)
  );

  return true;
end;
$$;

revoke all on function public.admin_cancel_order(uuid, text) from public;
revoke all on function public.admin_cancel_order(uuid, text) from anon;
grant execute on function public.admin_cancel_order(uuid, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- process_refund_webhook: locked refund rollup for Razorpay webhook
-- Follows canonical lock order: orders -> payments -> refunds
-- ─────────────────────────────────────────────────────────────
create or replace function public.process_refund_webhook(
  p_provider_payment_id text,
  p_provider_refund_id text,
  p_amount_paise integer,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_payment_id uuid;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_refunded integer := 0;
  v_next_status public.payment_status;
begin
  if p_provider_payment_id is null or p_provider_refund_id is null or p_amount_paise is null or p_amount_paise <= 0 then
    return jsonb_build_object('processed', false, 'reason', 'INVALID_INPUT');
  end if;

  select id, order_id into v_payment_id, v_order_id
    from public.payments
    where provider_payment_id = p_provider_payment_id;
  if not found then
    return jsonb_build_object('processed', false, 'reason', 'PAYMENT_NOT_FOUND');
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_order_id for update;
  -- 2. Lock payments
  select * into v_payment from public.payments where id = v_payment_id for update;

  insert into public.refunds (
    order_id, payment_id, provider_refund_id, amount_paise, status, reason,
    processed_at, provider_response
  ) values (
    v_payment.order_id, v_payment.id, p_provider_refund_id, p_amount_paise, 'processed',
    'Refund processed by payment provider', timezone('utc', now()), p_payload
  )
  on conflict (provider_refund_id) do update
    set status = 'processed',
        processed_at = coalesce(public.refunds.processed_at, timezone('utc', now())),
        provider_response = excluded.provider_response;

  select coalesce(sum(amount_paise), 0)
    into v_refunded
    from public.refunds
    where payment_id = v_payment.id
      and status = 'processed';

  v_next_status := case
    when v_refunded >= v_payment.amount_paise then 'refunded'
    else 'partially_refunded'
  end;

  update public.payments set status = v_next_status where id = v_payment.id;
  update public.orders set payment_status = v_next_status where id = v_payment.order_id;

  return jsonb_build_object(
    'processed', true,
    'order_number', v_order.order_number,
    'payment_status', v_next_status,
    'refunded_total_paise', v_refunded
  );
end;
$$;

revoke all on function public.process_refund_webhook(text, text, integer, jsonb) from public;
revoke all on function public.process_refund_webhook(text, text, integer, jsonb) from anon, authenticated;
grant execute on function public.process_refund_webhook(text, text, integer, jsonb) to service_role;
