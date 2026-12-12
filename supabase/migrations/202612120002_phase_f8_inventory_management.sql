-- Phase F8: Inventory Management Architecture, Immutability, Low-Stock Alerts & Return Restocking

-- 1. Optional purchase cost on product_variants (never default to selling price)
alter table public.product_variants
  add column if not exists cost_paise integer null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'variants_cost_nonnegative'
      and conrelid = 'public.product_variants'::regclass
  ) then
    alter table public.product_variants
      add constraint variants_cost_nonnegative
      check (cost_paise is null or cost_paise >= 0);
  end if;
end $$;

-- 2. Reservation before/after tracking & indexes on inventory_movements
alter table public.inventory_movements
  add column if not exists stock_reserved_before integer null,
  add column if not exists stock_reserved_after integer null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'inventory_reserved_nonnegative'
      and conrelid = 'public.inventory_movements'::regclass
  ) then
    alter table public.inventory_movements
      add constraint inventory_reserved_nonnegative
      check (
        (stock_reserved_before is null or stock_reserved_before >= 0)
        and (stock_reserved_after is null or stock_reserved_after >= 0)
      );
  end if;
end $$;

create index if not exists inventory_movements_created_at_idx
  on public.inventory_movements (created_at desc);

create index if not exists inventory_movements_reason_created_idx
  on public.inventory_movements (reason, created_at desc);

create index if not exists inventory_movements_created_by_idx
  on public.inventory_movements (created_by, created_at desc)
  where created_by is not null;

-- 3. Strict immutability for inventory_movements (RLS + revoke + trigger)
drop policy if exists "inventory_staff_all" on public.inventory_movements;
drop policy if exists "inventory_movements_staff_select" on public.inventory_movements;

create policy "inventory_movements_staff_select"
  on public.inventory_movements
  for select
  to authenticated
  using (public.is_staff());

revoke insert, update, delete on public.inventory_movements from anon, authenticated;

create or replace function public.prevent_inventory_movement_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'INVENTORY_MOVEMENTS_IMMUTABLE';
end;
$$;

drop trigger if exists inventory_movements_immutable_trg on public.inventory_movements;
create trigger inventory_movements_immutable_trg
  before update or delete on public.inventory_movements
  for each row execute function public.prevent_inventory_movement_mutation();

-- 4. Low-stock & out-of-stock alerts table with duplicate prevention
create table if not exists public.low_stock_alerts (
  id uuid primary key default gen_random_uuid(),
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  alert_type text not null check (alert_type in ('low_stock', 'out_of_stock')),
  status text not null default 'active' check (status in ('active', 'acknowledged', 'resolved')),
  sellable_at_trigger integer not null check (sellable_at_trigger >= 0),
  threshold_at_trigger integer not null check (threshold_at_trigger >= 0),
  notification_log_id uuid null references public.notification_logs(id) on delete set null,
  email_status text not null default 'pending' check (email_status in ('not_configured', 'pending', 'sent', 'failed', 'skipped')),
  last_error text null,
  triggered_at timestamptz not null default timezone('utc', now()),
  acknowledged_at timestamptz null,
  acknowledged_by uuid null references public.profiles(id) on delete set null,
  resolved_at timestamptz null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists low_stock_alerts_open_variant_idx
  on public.low_stock_alerts (variant_id)
  where status in ('active', 'acknowledged');

create index if not exists low_stock_alerts_status_triggered_idx
  on public.low_stock_alerts (status, triggered_at desc);

alter table public.low_stock_alerts enable row level security;

drop policy if exists "low_stock_alerts_staff_select" on public.low_stock_alerts;
create policy "low_stock_alerts_staff_select"
  on public.low_stock_alerts
  for select
  to authenticated
  using (public.is_staff());

revoke insert, update, delete on public.low_stock_alerts from anon, authenticated;

drop trigger if exists low_stock_alerts_updated_at on public.low_stock_alerts;
create trigger low_stock_alerts_updated_at
  before update on public.low_stock_alerts
  for each row execute function public.set_updated_at();

-- 5. Helper to sync low-stock / out-of-stock alert state for a variant
create or replace function public.sync_variant_low_stock_alert(p_variant_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
  v_existing public.low_stock_alerts%rowtype;
  v_sellable integer;
  v_alert_type text;
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_variant
    from public.product_variants
    where id = p_variant_id;

  if not found then
    return;
  end if;

  v_sellable := greatest(0, v_variant.stock_available - v_variant.stock_reserved);

  if not v_variant.active or v_sellable > v_variant.low_stock_threshold then
    update public.low_stock_alerts
      set status = 'resolved',
          resolved_at = v_now,
          updated_at = v_now
      where variant_id = p_variant_id
        and status in ('active', 'acknowledged');
    return;
  end if;

  v_alert_type := case when v_sellable <= 0 then 'out_of_stock' else 'low_stock' end;

  select * into v_existing
    from public.low_stock_alerts
    where variant_id = p_variant_id
      and status in ('active', 'acknowledged')
    limit 1
    for update;

  if found then
    if v_existing.alert_type = 'low_stock' and v_alert_type = 'out_of_stock' then
      update public.low_stock_alerts
        set alert_type = 'out_of_stock',
            status = 'active',
            sellable_at_trigger = v_sellable,
            threshold_at_trigger = v_variant.low_stock_threshold,
            email_status = 'pending',
            last_error = null,
            triggered_at = v_now,
            acknowledged_at = null,
            acknowledged_by = null,
            updated_at = v_now
        where id = v_existing.id;
    end if;
    return;
  end if;

  insert into public.low_stock_alerts (
    variant_id, alert_type, status, sellable_at_trigger, threshold_at_trigger, email_status, triggered_at
  ) values (
    p_variant_id, v_alert_type, 'active', v_sellable, v_variant.low_stock_threshold, 'pending', v_now
  )
  on conflict (variant_id) where status in ('active', 'acknowledged') do nothing;
end;
$$;

revoke all on function public.sync_variant_low_stock_alert(uuid) from public, anon, authenticated;
grant execute on function public.sync_variant_low_stock_alert(uuid) to service_role;

-- 6. Hardened admin_adjust_stock (mandatory reason/note + alert sync)
create or replace function public.admin_adjust_stock(
  p_variant_id uuid,
  p_delta integer,
  p_reason public.inventory_reason default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
  v_stock_before integer;
  v_stock_after integer;
  v_reason public.inventory_reason;
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_variant_id is null then
    raise exception 'INVALID_VARIANT';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'INVALID_DELTA';
  end if;

  if v_clean_note is null or char_length(v_clean_note) < 3 then
    raise exception 'ADJUSTMENT_REASON_REQUIRED';
  end if;

  v_reason := coalesce(
    p_reason,
    case when p_delta > 0 then 'restock'::public.inventory_reason else 'adjustment'::public.inventory_reason end
  );

  select * into v_variant
    from public.product_variants
    where id = p_variant_id
    for update;

  if not found then
    raise exception 'VARIANT_NOT_FOUND';
  end if;

  v_stock_before := v_variant.stock_available;
  v_stock_after := v_stock_before + p_delta;

  if v_stock_after < 0 then
    raise exception 'NEGATIVE_STOCK';
  end if;

  if v_stock_after < v_variant.stock_reserved then
    raise exception 'STOCK_BELOW_RESERVED';
  end if;

  update public.product_variants
    set stock_available = v_stock_after
    where id = p_variant_id;

  insert into public.inventory_movements (
    variant_id, delta, reason, reference_type, reference_id, note,
    stock_before, stock_after, stock_reserved_before, stock_reserved_after, created_by
  ) values (
    p_variant_id, p_delta, v_reason, 'manual', null, left(v_clean_note, 500),
    v_stock_before, v_stock_after, v_variant.stock_reserved, v_variant.stock_reserved, auth.uid()
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'inventory.adjusted', 'product_variant', p_variant_id::text,
    jsonb_build_object('stock_available', v_stock_before, 'stock_reserved', v_variant.stock_reserved),
    jsonb_build_object('stock_available', v_stock_after, 'delta', p_delta, 'reason', v_reason, 'note', left(v_clean_note, 500))
  );

  perform public.sync_variant_low_stock_alert(p_variant_id);

  return jsonb_build_object(
    'variant_id', p_variant_id,
    'product_id', v_variant.product_id,
    'stock_before', v_stock_before,
    'stock_after', v_stock_after,
    'stock_reserved', v_variant.stock_reserved,
    'delta', p_delta,
    'reason', v_reason
  );
end;
$$;

revoke all on function public.admin_adjust_stock(uuid, integer, public.inventory_reason, text) from public, anon;
grant execute on function public.admin_adjust_stock(uuid, integer, public.inventory_reason, text) to authenticated, service_role;

-- 7. Opening stock / physical stock count correction RPC
create or replace function public.admin_set_stock_level(
  p_variant_id uuid,
  p_target_stock integer,
  p_reason public.inventory_reason default 'correction'::public.inventory_reason,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
  v_delta integer;
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_variant_id is null then
    raise exception 'INVALID_VARIANT';
  end if;

  if p_target_stock is null or p_target_stock < 0 then
    raise exception 'NEGATIVE_STOCK';
  end if;

  if v_clean_note is null or char_length(v_clean_note) < 3 then
    raise exception 'ADJUSTMENT_REASON_REQUIRED';
  end if;

  select * into v_variant
    from public.product_variants
    where id = p_variant_id
    for update;

  if not found then
    raise exception 'VARIANT_NOT_FOUND';
  end if;

  if p_target_stock < v_variant.stock_reserved then
    raise exception 'STOCK_BELOW_RESERVED';
  end if;

  v_delta := p_target_stock - v_variant.stock_available;

  if v_delta = 0 then
    return jsonb_build_object(
      'variant_id', p_variant_id,
      'product_id', v_variant.product_id,
      'stock_before', v_variant.stock_available,
      'stock_after', v_variant.stock_available,
      'stock_reserved', v_variant.stock_reserved,
      'delta', 0,
      'reason', p_reason
    );
  end if;

  update public.product_variants
    set stock_available = p_target_stock
    where id = p_variant_id;

  insert into public.inventory_movements (
    variant_id, delta, reason, reference_type, reference_id, note,
    stock_before, stock_after, stock_reserved_before, stock_reserved_after, created_by
  ) values (
    p_variant_id, v_delta, coalesce(p_reason, 'correction'::public.inventory_reason),
    'manual', null, left(v_clean_note, 500),
    v_variant.stock_available, p_target_stock, v_variant.stock_reserved, v_variant.stock_reserved, auth.uid()
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'inventory.corrected', 'product_variant', p_variant_id::text,
    jsonb_build_object('stock_available', v_variant.stock_available, 'stock_reserved', v_variant.stock_reserved),
    jsonb_build_object('stock_available', p_target_stock, 'delta', v_delta, 'reason', coalesce(p_reason, 'correction'::public.inventory_reason), 'note', left(v_clean_note, 500))
  );

  perform public.sync_variant_low_stock_alert(p_variant_id);

  return jsonb_build_object(
    'variant_id', p_variant_id,
    'product_id', v_variant.product_id,
    'stock_before', v_variant.stock_available,
    'stock_after', p_target_stock,
    'stock_reserved', v_variant.stock_reserved,
    'delta', v_delta,
    'reason', coalesce(p_reason, 'correction'::public.inventory_reason)
  );
end;
$$;

revoke all on function public.admin_set_stock_level(uuid, integer, public.inventory_reason, text) from public, anon;
grant execute on function public.admin_set_stock_level(uuid, integer, public.inventory_reason, text) to authenticated, service_role;

-- 8. Update variant low-stock threshold & optional cost_paise
create or replace function public.admin_update_variant_inventory_settings(
  p_variant_id uuid,
  p_low_stock_threshold integer,
  p_cost_paise integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_variant_id is null then
    raise exception 'INVALID_VARIANT';
  end if;

  if p_low_stock_threshold is null or p_low_stock_threshold < 0 then
    raise exception 'INVALID_THRESHOLD';
  end if;

  if p_cost_paise is not null and p_cost_paise < 0 then
    raise exception 'INVALID_COST';
  end if;

  select * into v_variant
    from public.product_variants
    where id = p_variant_id
    for update;

  if not found then
    raise exception 'VARIANT_NOT_FOUND';
  end if;

  update public.product_variants
    set low_stock_threshold = p_low_stock_threshold,
        cost_paise = p_cost_paise
    where id = p_variant_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'inventory.settings_updated', 'product_variant', p_variant_id::text,
    jsonb_build_object('low_stock_threshold', v_variant.low_stock_threshold, 'cost_paise', v_variant.cost_paise),
    jsonb_build_object('low_stock_threshold', p_low_stock_threshold, 'cost_paise', p_cost_paise)
  );

  perform public.sync_variant_low_stock_alert(p_variant_id);

  return jsonb_build_object(
    'variant_id', p_variant_id,
    'low_stock_threshold', p_low_stock_threshold,
    'cost_paise', p_cost_paise
  );
end;
$$;

revoke all on function public.admin_update_variant_inventory_settings(uuid, integer, integer) from public, anon;
grant execute on function public.admin_update_variant_inventory_settings(uuid, integer, integer) to authenticated, service_role;

-- 9. Authorized return inspection & restocking RPC (prevents over-restocking)
create or replace function public.admin_restock_returned_item(
  p_order_id uuid,
  p_variant_id uuid,
  p_quantity integer,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_ordered_qty integer := 0;
  v_already_restocked integer := 0;
  v_variant public.product_variants%rowtype;
  v_stock_before integer;
  v_stock_after integer;
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_order_id is null or p_variant_id is null then
    raise exception 'INVALID_ARGUMENT';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'INVALID_QUANTITY';
  end if;

  if v_clean_note is null or char_length(v_clean_note) < 3 then
    raise exception 'ADJUSTMENT_REASON_REQUIRED';
  end if;

  select * into v_order
    from public.orders
    where id = p_order_id
    for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.fulfilment_status <> 'returned' then
    raise exception 'ORDER_NOT_RETURNED';
  end if;

  select coalesce(sum(quantity), 0)::integer into v_ordered_qty
    from public.order_items
    where order_id = p_order_id
      and variant_id = p_variant_id;

  if v_ordered_qty <= 0 then
    raise exception 'ITEM_NOT_IN_ORDER';
  end if;

  select coalesce(sum(delta), 0)::integer into v_already_restocked
    from public.inventory_movements
    where reference_type = 'order'
      and reference_id = p_order_id
      and variant_id = p_variant_id
      and reason = 'return';

  if (v_already_restocked + p_quantity) > v_ordered_qty then
    raise exception 'RESTOCK_EXCEEDS_RETURNED_QTY';
  end if;

  select * into v_variant
    from public.product_variants
    where id = p_variant_id
    for update;

  if not found then
    raise exception 'VARIANT_NOT_FOUND';
  end if;

  v_stock_before := v_variant.stock_available;
  v_stock_after := v_stock_before + p_quantity;

  update public.product_variants
    set stock_available = v_stock_after
    where id = p_variant_id;

  insert into public.inventory_movements (
    variant_id, delta, reason, reference_type, reference_id, note,
    stock_before, stock_after, stock_reserved_before, stock_reserved_after, created_by
  ) values (
    p_variant_id, p_quantity, 'return', 'order', p_order_id, left(v_clean_note, 500),
    v_stock_before, v_stock_after, v_variant.stock_reserved, v_variant.stock_reserved, auth.uid()
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'inventory.return_restocked', 'order', p_order_id::text,
    jsonb_build_object('variant_id', p_variant_id, 'stock_available', v_stock_before, 'restocked_before', v_already_restocked),
    jsonb_build_object('variant_id', p_variant_id, 'stock_available', v_stock_after, 'quantity', p_quantity, 'note', left(v_clean_note, 500))
  );

  perform public.sync_variant_low_stock_alert(p_variant_id);

  return jsonb_build_object(
    'order_id', p_order_id,
    'variant_id', p_variant_id,
    'restocked_quantity', p_quantity,
    'total_restocked', v_already_restocked + p_quantity,
    'ordered_quantity', v_ordered_qty,
    'stock_after', v_stock_after
  );
end;
$$;

revoke all on function public.admin_restock_returned_item(uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_restock_returned_item(uuid, uuid, integer, text) to authenticated, service_role;

-- 10. Acknowledge low-stock alert RPC
create or replace function public.admin_acknowledge_low_stock_alert(p_alert_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  update public.low_stock_alerts
    set status = 'acknowledged',
        acknowledged_at = coalesce(acknowledged_at, v_now),
        acknowledged_by = coalesce(acknowledged_by, auth.uid()),
        updated_at = v_now
    where id = p_alert_id
      and status = 'active';

  return found;
end;
$$;

revoke all on function public.admin_acknowledge_low_stock_alert(uuid) from public, anon;
grant execute on function public.admin_acknowledge_low_stock_alert(uuid) to authenticated, service_role;

-- 11. Update create_order to log 'reservation' in inventory_movements & sync low-stock alerts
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
set search_path = public, extensions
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
  v_actor_type text;
  v_actor_key text;
  v_request_fingerprint text;
  v_billing jsonb := null;
  v_variant_id uuid;
  v_qty integer;
  v_stock_avail integer;
  v_res_after integer;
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

  v_actor_type := case when p_user_id is not null then 'user' else 'guest' end;
  v_actor_key := case
    when p_user_id is not null then 'user:' || p_user_id::text
    else 'guest:' || trim(p_guest_session_hash)
  end;

  v_request_fingerprint := encode(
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
    idempotency_key, actor_type, actor_key, request_fingerprint, status
  ) values (
    p_idempotency_key, v_actor_type, v_actor_key, v_request_fingerprint, 'in_progress'
  )
  on conflict (idempotency_key) do nothing;

  select * into v_idem
  from public.checkout_idempotency
  where idempotency_key = p_idempotency_key
  for update;

  if v_idem.actor_key <> v_actor_key then
    raise exception 'IDEMPOTENCY_ACTOR_MISMATCH';
  end if;

  if v_idem.request_fingerprint <> v_request_fingerprint then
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
    v_variant_id := (v_line.value->>'variant_id')::uuid;
    v_qty := (v_line.value->>'quantity')::integer;

    insert into public.order_items (
      order_id, product_id, variant_id, product_name, hindi_name, sku, variant_label,
      product_type, image_url, quantity, unit_price_paise, mrp_paise, tax_rate_bps,
      discount_paise, tax_paise, line_total_paise
    ) values (
      v_order.id,
      (v_line.value->>'product_id')::uuid,
      v_variant_id,
      v_line.value->>'product_name',
      v_line.value->>'hindi_name',
      v_line.value->>'sku',
      v_line.value->>'variant_label',
      (v_line.value->>'product_type')::public.product_type,
      v_line.value->>'image_url',
      v_qty,
      (v_line.value->>'unit_price_paise')::integer,
      (v_line.value->>'mrp_paise')::integer,
      (v_line.value->>'tax_rate_bps')::integer,
      (v_line.value->>'discount_paise')::integer,
      (v_line.value->>'tax_paise')::integer,
      (v_line.value->>'line_subtotal_paise')::integer
    );

    update public.product_variants
      set stock_reserved = stock_reserved + v_qty
      where id = v_variant_id
      returning stock_available, stock_reserved into v_stock_avail, v_res_after;

    insert into public.stock_reservations (
      order_id, variant_id, quantity, expires_at
    ) values (
      v_order.id,
      v_variant_id,
      v_qty,
      v_expires
    );

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note,
      stock_before, stock_after, stock_reserved_before, stock_reserved_after
    ) values (
      v_variant_id, -v_qty, 'reservation', 'order', v_order.id,
      'Stock reserved at checkout for order ' || v_order.order_number,
      v_stock_avail, v_stock_avail, greatest(0, v_res_after - v_qty), v_res_after
    );

    perform public.sync_variant_low_stock_alert(v_variant_id);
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

-- 12. Update release_expired_reservations to log inventory_movements & sync alerts
create or replace function public.release_expired_reservations()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
  v_variant public.product_variants%rowtype;
  v_res_after integer;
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
    for v_res in
      select * from public.stock_reservations
      where order_id = v_order.id
        and status = 'active'
        and expires_at <= v_now
      order by variant_id asc
      for update
    loop
      select * into v_variant from public.product_variants where id = v_res.variant_id for update;

      update public.product_variants
        set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
        where id = v_res.variant_id
        returning stock_reserved into v_res_after;

      update public.stock_reservations
        set status = 'expired', released_at = v_now
        where id = v_res.id;

      insert into public.inventory_movements (
        variant_id, delta, reason, reference_type, reference_id, note,
        stock_before, stock_after, stock_reserved_before, stock_reserved_after
      ) values (
        v_res.variant_id, v_res.quantity, 'reservation_release', 'order', v_order.id,
        'Reservation expired for order ' || v_order.order_number,
        v_variant.stock_available, v_variant.stock_available, v_variant.stock_reserved, v_res_after
      );

      perform public.sync_variant_low_stock_alert(v_res.variant_id);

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

-- 13. Update mark_payment_failed to log inventory_movements & sync alerts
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
  v_variant public.product_variants%rowtype;
  v_res_after integer;
  v_has_paid boolean := false;
  v_now timestamptz := timezone('utc', now());
begin
  select order_id into v_order_id
    from public.payments
    where provider_order_id = p_provider_order_id
    order by created_at asc
    limit 1;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  select * into v_order from public.orders where id = v_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  perform 1 from public.payments
    where order_id = v_order.id
    order by created_at asc, id asc
    for update;

  select exists (
    select 1 from public.payments
    where order_id = v_order.id
      and status in ('paid', 'partially_refunded', 'refunded')
  ) into v_has_paid;

  if v_order.payment_status in ('paid', 'partially_refunded', 'refunded') or v_has_paid then
    return jsonb_build_object('order_number', v_order.order_number, 'already_paid', true);
  end if;

  select * into v_payment from public.payments
    where order_id = v_order.id
      and provider_order_id = p_provider_order_id
    order by created_at desc
    limit 1;

  update public.payments
    set status = 'failed',
        failed_at = coalesce(failed_at, v_now),
        error_description = coalesce(p_reason, error_description),
        updated_at = v_now
    where id = v_payment.id;

  for v_res in
    select * from public.stock_reservations
    where order_id = v_order.id and status = 'active'
    order by variant_id asc
    for update
  loop
    select * into v_variant from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning stock_reserved into v_res_after;

    update public.stock_reservations
      set status = 'released', released_at = v_now
      where id = v_res.id;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note,
      stock_before, stock_after, stock_reserved_before, stock_reserved_after
    ) values (
      v_res.variant_id, v_res.quantity, 'reservation_release', 'order', v_order.id,
      'Reservation released after payment failure',
      v_variant.stock_available, v_variant.stock_available, v_variant.stock_reserved, v_res_after
    );

    perform public.sync_variant_low_stock_alert(v_res.variant_id);
  end loop;

  update public.orders
    set payment_status = 'failed',
        fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, v_now),
        cancellation_source = coalesce(cancellation_source, 'payment_failed')
    where id = v_order.id
    returning * into v_order;

  update public.coupon_redemptions
    set status = 'released', released_at = v_now
    where order_id = v_order.id and status = 'reserved';

  return jsonb_build_object('order_number', v_order.order_number, 'already_paid', false);
end;
$$;

-- 14. Update cancel_unpaid_order & admin_cancel_order to include stock_before, reserved tracking & alert sync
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
  v_variant public.product_variants%rowtype;
  v_res_after integer;
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    return false;
  end if;
  if v_order.payment_status in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'ORDER_ALREADY_PAID';
  end if;
  if v_order.fulfilment_status = 'cancelled' then
    return true;
  end if;

  perform 1 from public.payments
    where order_id = p_order_id and status = 'pending'
    order by id asc
    for update;

  update public.payments
    set status = 'failed', failed_at = coalesce(failed_at, v_now),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

  for v_res in
    select * from public.stock_reservations
    where order_id = p_order_id and status = 'active'
    order by variant_id asc
    for update
  loop
    select * into v_variant from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning stock_reserved into v_res_after;

    update public.stock_reservations
      set status = 'released', released_at = v_now
      where id = v_res.id;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note,
      stock_before, stock_after, stock_reserved_before, stock_reserved_after
    ) values (
      v_res.variant_id, v_res.quantity, 'reservation_release', 'order', p_order_id,
      coalesce(nullif(trim(p_reason), ''), 'Reservation released on unpaid order cancellation'),
      v_variant.stock_available, v_variant.stock_available, v_variant.stock_reserved, v_res_after
    );

    perform public.sync_variant_low_stock_alert(v_res.variant_id);
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, v_now),
        cancellation_source = coalesce(cancellation_source, 'customer'),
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

  update public.coupon_redemptions
    set status = 'released', released_at = v_now
    where order_id = p_order_id and status = 'reserved';

  return true;
end;
$$;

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
  v_variant public.product_variants%rowtype;
  v_res_after integer;
  v_now timestamptz := timezone('utc', now());
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;
  if v_order.payment_status in ('paid', 'partially_refunded') then
    raise exception 'ORDER_ALREADY_PAID';
  end if;
  if v_order.fulfilment_status = 'cancelled' then
    return true;
  end if;

  perform 1 from public.payments
    where order_id = p_order_id and status = 'pending'
    order by id asc
    for update;

  update public.payments
    set status = 'failed', failed_at = coalesce(failed_at, v_now),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

  for v_res in
    select * from public.stock_reservations
    where order_id = p_order_id and status = 'active'
    order by variant_id asc
    for update
  loop
    select * into v_variant from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning stock_reserved into v_res_after;

    update public.stock_reservations
      set status = 'released', released_at = v_now
      where id = v_res.id;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note,
      stock_before, stock_after, stock_reserved_before, stock_reserved_after, created_by
    ) values (
      v_res.variant_id, v_res.quantity, 'reservation_release', 'order', p_order_id,
      'Reservation released by admin cancellation',
      v_variant.stock_available, v_variant.stock_available, v_variant.stock_reserved, v_res_after, auth.uid()
    );

    perform public.sync_variant_low_stock_alert(v_res.variant_id);
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, v_now),
        cancellation_source = 'admin',
        payment_status = case when payment_status = 'pending' then 'failed' else payment_status end,
        cancellation_request_status = case when cancellation_request_status = 'requested' then 'approved' else cancellation_request_status end,
        cancellation_reviewed_at = case when cancellation_request_status = 'requested' then v_now else cancellation_reviewed_at end,
        cancellation_reviewed_by = case when cancellation_request_status = 'requested' then auth.uid() else cancellation_reviewed_by end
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

  update public.coupon_redemptions
    set status = 'released', released_at = v_now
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

-- 15. Trigger to sync low-stock / out-of-stock alert state on every inventory movement
create or replace function public.trg_sync_low_stock_on_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.sync_variant_low_stock_alert(new.variant_id);
  return new;
end;
$$;

drop trigger if exists inventory_movements_low_stock_sync_trg on public.inventory_movements;
create trigger inventory_movements_low_stock_sync_trg
  after insert on public.inventory_movements
  for each row execute function public.trg_sync_low_stock_on_movement();
