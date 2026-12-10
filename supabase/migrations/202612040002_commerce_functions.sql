-- Vasudhaiva commerce functions
-- All order creation, reservation, payment capture and expiry logic is
-- transactional and server-only. Clients never set prices or payment status.

-- ─────────────────────────────────────────────────────────────
-- Rate limiting
-- ─────────────────────────────────────────────────────────────
create or replace function public.consume_rate_limit(
  p_key text,
  p_scope text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_expires timestamptz;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    raise exception 'Invalid rate limit configuration';
  end if;

  insert into public.rate_limits (key, scope, count, window_start, expires_at)
  values (p_key, p_scope, 1, timezone('utc', now()),
          timezone('utc', now()) + make_interval(secs => p_window_seconds))
  on conflict (key, scope) do update
    set count = case
          when public.rate_limits.expires_at <= timezone('utc', now()) then 1
          else public.rate_limits.count + 1
        end,
        window_start = case
          when public.rate_limits.expires_at <= timezone('utc', now()) then timezone('utc', now())
          else public.rate_limits.window_start
        end,
        expires_at = case
          when public.rate_limits.expires_at <= timezone('utc', now())
            then timezone('utc', now()) + make_interval(secs => p_window_seconds)
          else public.rate_limits.expires_at
        end
  returning count, expires_at into v_count, v_expires;

  allowed := v_count <= p_limit;
  retry_after_seconds := greatest(
    0,
    ceil(extract(epoch from (v_expires - timezone('utc', now()))))::integer
  );
  return next;
end;
$$;

revoke all on function public.consume_rate_limit(text, text, integer, integer) from public;
revoke all on function public.consume_rate_limit(text, text, integer, integer) from anon, authenticated;
grant execute on function public.consume_rate_limit(text, text, integer, integer) to service_role;

-- ─────────────────────────────────────────────────────────────
-- Create order + reserve stock (single transaction)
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
  v_line jsonb;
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
  v_quantity integer;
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

  -- Validate and price every line from the database. Never trust client prices.
  for v_item in
    select (value->>'variantId')::uuid as variant_id,
           sum((value->>'quantity')::integer)::integer as quantity
    from jsonb_array_elements(p_items)
    group by 1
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

  -- Coupon validation is server-side only.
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
-- Payment capture (idempotent)
-- ─────────────────────────────────────────────────────────────
create or replace function public.mark_payment_captured(
  p_provider_order_id text,
  p_provider_payment_id text,
  p_amount_paise integer,
  p_method text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
  v_stock_after integer;
begin
  select * into v_payment from public.payments
    where provider_order_id = p_provider_order_id
    for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if v_payment.status = 'paid' then
    select * into v_order from public.orders where id = v_payment.order_id;
    return jsonb_build_object('order_number', v_order.order_number, 'already_processed', true);
  end if;

  if p_amount_paise <> v_payment.amount_paise then
    raise exception 'PAYMENT_AMOUNT_MISMATCH';
  end if;

  update public.payments
    set status = 'paid', provider_payment_id = p_provider_payment_id,
        method = coalesce(p_method, method), captured = true,
        captured_at = timezone('utc', now()), raw_summary = p_payload
    where id = v_payment.id;

  update public.orders
    set payment_status = 'paid', fulfilment_status = 'confirmed',
        paid_at = timezone('utc', now()), confirmed_at = timezone('utc', now())
    where id = v_payment.order_id
    returning * into v_order;

  for v_res in
    select * from public.stock_reservations
    where order_id = v_order.id and status = 'active'
    for update
  loop
    update public.product_variants
      set stock_available = greatest(0, stock_available - v_res.quantity),
          stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning stock_available into v_stock_after;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note, stock_after
    ) values (
      v_res.variant_id, -v_res.quantity, 'sale', 'order', v_order.id,
      'Stock consumed after successful payment', v_stock_after
    );

    update public.stock_reservations
      set status = 'consumed', consumed_at = timezone('utc', now())
      where id = v_res.id;
  end loop;

  update public.coupon_redemptions
    set status = 'applied', applied_at = timezone('utc', now())
    where order_id = v_order.id and status = 'reserved';

  return jsonb_build_object('order_number', v_order.order_number, 'already_processed', false);
end;
$$;

revoke all on function public.mark_payment_captured(text, text, integer, text, jsonb) from public;
revoke all on function public.mark_payment_captured(text, text, integer, text, jsonb) from anon, authenticated;
grant execute on function public.mark_payment_captured(text, text, integer, text, jsonb) to service_role;

-- ─────────────────────────────────────────────────────────────
-- Payment failure / reservation release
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
  v_payment public.payments%rowtype;
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
begin
  select * into v_payment from public.payments
    where provider_order_id = p_provider_order_id
    for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if v_payment.status = 'paid' then
    select * into v_order from public.orders where id = v_payment.order_id;
    return jsonb_build_object('order_number', v_order.order_number, 'already_paid', true);
  end if;

  update public.payments
    set status = 'failed', failed_at = timezone('utc', now()),
        error_description = coalesce(p_reason, error_description)
    where id = v_payment.id;

  for v_res in
    select * from public.stock_reservations
    where order_id = v_payment.order_id and status = 'active'
    for update
  loop
    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id;
    update public.stock_reservations
      set status = 'released', released_at = timezone('utc', now())
      where id = v_res.id;
  end loop;

  update public.orders
    set payment_status = 'failed', fulfilment_status = 'cancelled',
        cancelled_at = timezone('utc', now())
    where id = v_payment.order_id
    returning * into v_order;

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
-- Expire abandoned reservations (invoked by a protected cron route)
-- ─────────────────────────────────────────────────────────────
create or replace function public.release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res public.stock_reservations%rowtype;
  v_count integer := 0;
begin
  for v_res in
    select * from public.stock_reservations
    where status = 'active' and expires_at <= timezone('utc', now())
    for update skip locked
  loop
    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id;

    update public.stock_reservations
      set status = 'expired', released_at = timezone('utc', now())
      where id = v_res.id;

    update public.orders
      set fulfilment_status = 'cancelled', cancelled_at = timezone('utc', now())
      where id = v_res.order_id
        and payment_status = 'pending'
        and fulfilment_status not in ('cancelled', 'delivered');

    update public.coupon_redemptions
      set status = 'released', released_at = timezone('utc', now())
      where order_id = v_res.order_id and status = 'reserved';

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function public.release_expired_reservations() from public;
revoke all on function public.release_expired_reservations() from anon, authenticated;
grant execute on function public.release_expired_reservations() to service_role;

-- ─────────────────────────────────────────────────────────────
-- Cancel an unpaid order and release its reservations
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
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    return false;
  end if;
  if v_order.payment_status = 'paid' then
    raise exception 'ORDER_ALREADY_PAID';
  end if;

  for v_res in
    select * from public.stock_reservations
    where order_id = p_order_id and status = 'active'
    for update
  loop
    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id;
    update public.stock_reservations
      set status = 'released', released_at = timezone('utc', now())
      where id = v_res.id;
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled', cancelled_at = timezone('utc', now()),
        payment_status = case when payment_status = 'pending' then 'failed' else payment_status end
    where id = p_order_id;

  update public.coupon_redemptions
    set status = 'released', released_at = timezone('utc', now())
    where order_id = p_order_id and status = 'reserved';

  update public.payments
    set status = 'failed', failed_at = timezone('utc', now()),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

  return true;
end;
$$;

revoke all on function public.cancel_unpaid_order(uuid, text) from public;
revoke all on function public.cancel_unpaid_order(uuid, text) from anon, authenticated;
grant execute on function public.cancel_unpaid_order(uuid, text) to service_role;
