-- Phase F5: Complete Checkout Functionality (Billing Address Snapshot)
-- Incremental, non-destructive migration.
-- Adds nullable billing_address jsonb to public.orders and updates create_order
-- to optionally accept p_billing_address while preserving all Phase F4 shipping
-- and Phase 4 idempotency guarantees.

alter table public.orders
  add column if not exists billing_address jsonb;

drop function if exists public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text);

create or replace function public.create_order(
  p_idempotency_key text,
  p_user_id uuid,
  p_guest_token_hash text,
  p_customer jsonb,
  p_address jsonb,
  p_items jsonb,
  p_coupon_code text default null,
  p_expected_total_paise integer default null,
  p_guest_session_hash text default null,
  p_billing_address jsonb default null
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
  v_billing jsonb := null;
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
  if p_billing_address is not null then
    if trim(coalesce(p_billing_address->>'postalCode', '')) !~ '^[1-9][0-9]{5}$'
       or length(trim(coalesce(p_billing_address->>'fullName', ''))) < 2
       or length(trim(coalesce(p_billing_address->>'line1', ''))) < 5
       or length(trim(coalesce(p_billing_address->>'city', ''))) < 2
       or length(trim(coalesce(p_billing_address->>'state', ''))) < 2 then
      raise exception 'INVALID_BILLING_ADDRESS';
    end if;
    v_billing := jsonb_build_object(
      'fullName', trim(p_billing_address->>'fullName'),
      'phone', trim(coalesce(p_billing_address->>'phone', '')),
      'email', lower(trim(coalesce(p_billing_address->>'email', ''))),
      'line1', trim(p_billing_address->>'line1'),
      'line2', nullif(trim(coalesce(p_billing_address->>'line2', '')), ''),
      'landmark', nullif(trim(coalesce(p_billing_address->>'landmark', '')), ''),
      'city', trim(p_billing_address->>'city'),
      'state', trim(p_billing_address->>'state'),
      'postalCode', trim(p_billing_address->>'postalCode'),
      'country', 'India'
    );
  end if;
  if p_user_id is null and length(trim(coalesce(p_guest_session_hash, ''))) < 32 then
    raise exception 'GUEST_SESSION_REQUIRED';
  end if;

  v_actor_key := case
    when p_user_id is not null then 'user:' || p_user_id::text
    else 'guest:' || trim(p_guest_session_hash)
  end;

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
          'state', v_state,
          'billingPostalCode', coalesce(v_billing->>'postalCode', '')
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
    tax_mode, coupon_id, coupon_code, customer_note, billing_address, reservation_expires_at
  ) values (
    p_user_id, p_guest_token_hash, nullif(trim(p_guest_session_hash), ''), p_idempotency_key,
    v_customer_name, v_email, v_phone, 'pending', 'pending_confirmation',
    v_subtotal, v_discount, v_tax, v_shipping, v_total,
    'inclusive', v_coupon_id, v_coupon_code, nullif(trim(p_customer->>'note'), ''), v_billing, v_expires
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

revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text, jsonb) from public;
revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text, jsonb) from anon, authenticated;
grant execute on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text, jsonb) to service_role;
