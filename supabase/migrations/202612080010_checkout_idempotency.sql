-- Phase 4B: Durable Checkout Idempotency & Actor Isolation

create table if not exists public.checkout_idempotency (
  idempotency_key text primary key,
  actor_type text not null check (actor_type in ('user', 'guest')),
  actor_key text not null,
  request_fingerprint text not null,
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'failed')),
  order_id uuid references public.orders(id) on delete set null,
  error_code text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists checkout_idempotency_actor_idx
  on public.checkout_idempotency (actor_type, actor_key, created_at desc);

create index if not exists checkout_idempotency_order_idx
  on public.checkout_idempotency (order_id)
  where order_id is not null;

revoke all on table public.checkout_idempotency from public;
revoke all on table public.checkout_idempotency from anon, authenticated;
grant all on table public.checkout_idempotency to service_role;

alter table public.orders
  add column if not exists guest_session_hash text;

create index if not exists orders_guest_session_hash_idx
  on public.orders (guest_session_hash)
  where guest_session_hash is not null;

-- Drop 8-parameter overload so 7/8/9-parameter calls remain unambiguous.
drop function if exists public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer);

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
set search_path = public, extensions
as $$
declare
  v_idem public.checkout_idempotency%rowtype;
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
  v_actor_type text;
  v_actor_key text;
  v_canonical_items jsonb;
  v_fingerprint text;
  v_expires timestamptz := timezone('utc', now()) + interval '15 minutes';
begin
  if p_idempotency_key is null or char_length(trim(p_idempotency_key)) < 12 then
    raise exception 'INVALID_IDEMPOTENCY_KEY';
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

  if p_user_id is not null then
    v_actor_type := 'user';
    v_actor_key := p_user_id::text;
  else
    v_actor_type := 'guest';
    v_actor_key := coalesce(nullif(trim(p_guest_session_hash), ''), nullif(trim(p_guest_token_hash), ''));
    if v_actor_key is null then
      raise exception 'GUEST_SESSION_REQUIRED';
    end if;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'variantId', (elem->>'variantId'),
        'quantity', (elem->>'quantity')::integer
      )
      order by (elem->>'variantId') asc
    ),
    '[]'::jsonb
  )
  into v_canonical_items
  from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as elem;

  v_fingerprint := encode(
    digest(
      jsonb_build_object(
        'actor_type', v_actor_type,
        'actor_key', v_actor_key,
        'items', v_canonical_items,
        'coupon_code', upper(coalesce(nullif(trim(p_coupon_code), ''), '')),
        'customer_email', v_email::text,
        'customer_name', v_customer_name,
        'customer_phone', v_phone,
        'address', jsonb_build_object(
          'fullName', trim(coalesce(p_address->>'fullName', '')),
          'phone', trim(coalesce(p_address->>'phone', '')),
          'email', lower(trim(coalesce(p_address->>'email', ''))),
          'line1', trim(coalesce(p_address->>'line1', '')),
          'line2', trim(coalesce(p_address->>'line2', '')),
          'landmark', trim(coalesce(p_address->>'landmark', '')),
          'city', trim(coalesce(p_address->>'city', '')),
          'state', trim(coalesce(p_address->>'state', '')),
          'postalCode', v_postal_code
        ),
        'expected_total_paise', p_expected_total_paise
      )::text,
      'sha256'
    ),
    'hex'
  );

  -- Reserve the idempotency row and serialize concurrent identical submissions.
  insert into public.checkout_idempotency (
    idempotency_key, actor_type, actor_key, request_fingerprint, status
  ) values (
    p_idempotency_key, v_actor_type, v_actor_key, v_fingerprint, 'in_progress'
  )
  on conflict (idempotency_key) do nothing;

  select * into v_idem
    from public.checkout_idempotency
    where idempotency_key = p_idempotency_key
    for update;

  if v_idem.actor_type <> v_actor_type or v_idem.actor_key <> v_actor_key then
    raise exception 'IDEMPOTENCY_ACTOR_MISMATCH';
  end if;

  if v_idem.request_fingerprint <> v_fingerprint then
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

  -- Legacy compatibility fallback if an order predates checkout_idempotency.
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
    'item_count', v_item_count,
    'reservation_expires_at', v_order.reservation_expires_at,
    'reused', false
  );
end;
$$;

revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) from public;
revoke all on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) from anon, authenticated;
grant execute on function public.create_order(text, uuid, text, jsonb, jsonb, jsonb, text, integer, text) to service_role;
