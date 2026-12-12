-- Phase F6: Order Management, Cancellation Requests, State Transitions & Invoice Hardening

-- 1. Cancellation request columns on public.orders
alter table public.orders
  add column if not exists cancellation_requested_at timestamptz,
  add column if not exists cancellation_reason text,
  add column if not exists cancellation_request_status text,
  add column if not exists cancellation_reviewed_at timestamptz,
  add column if not exists cancellation_reviewed_by uuid references public.profiles(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'orders_cancellation_request_status_check'
  ) then
    alter table public.orders
      add constraint orders_cancellation_request_status_check
      check (cancellation_request_status is null or cancellation_request_status in ('requested', 'approved', 'rejected'));
  end if;
end;
$$;

create index if not exists orders_cancellation_requested_idx
  on public.orders (cancellation_requested_at desc)
  where cancellation_request_status = 'requested';

-- 2. Enhance cancel_unpaid_order: idempotent + inventory_movements + status history note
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
  v_stock_after integer;
begin
  -- 1. Lock orders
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
      variant_id, delta, reason, reference_type, reference_id, note, stock_after
    ) values (
      v_res.variant_id, v_res.quantity, 'reservation_release', 'order', p_order_id,
      coalesce(nullif(trim(p_reason), ''), 'Reservation released on unpaid order cancellation'),
      v_stock_after
    );
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = coalesce(cancelled_at, timezone('utc', now())),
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

-- 3. Fix admin_cancel_order: allow cancelling fully refunded orders, still block paid/partially_refunded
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
  if v_order.payment_status in ('paid', 'partially_refunded') then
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
        payment_status = case when payment_status = 'pending' then 'failed' else payment_status end,
        cancellation_request_status = case when cancellation_request_status = 'requested' then 'approved' else cancellation_request_status end,
        cancellation_reviewed_at = case when cancellation_request_status = 'requested' then timezone('utc', now()) else cancellation_reviewed_at end,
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

-- 4. Tighten admin_update_fulfilment state transitions (block all reverse transitions)
create or replace function public.admin_update_fulfilment(
  p_order_id uuid,
  p_status public.fulfilment_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;
  if p_status is null then
    raise exception 'INVALID_FULFILMENT_STATUS';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.fulfilment_status = 'cancelled' and p_status <> 'cancelled' then
    raise exception 'ORDER_CANCELLED';
  end if;

  if p_status = 'cancelled' then
    raise exception 'USE_CANCEL_ORDER_RPC';
  end if;

  -- Reconciliation-required orders cannot advance into active fulfilment
  if v_order.reconciliation_required
     and p_status in ('confirmed', 'processing', 'packed', 'shipped', 'delivered') then
    raise exception 'ORDER_RECONCILIATION_REQUIRED';
  end if;

  -- Unpaid orders cannot enter fulfilment
  if v_order.payment_status not in ('paid', 'partially_refunded', 'refunded')
     and p_status in ('confirmed', 'processing', 'packed', 'shipped', 'delivered', 'returned') then
    raise exception 'ORDER_NOT_PAID';
  end if;

  -- Terminal/reverse transition guards
  if v_order.fulfilment_status = 'returned' and p_status <> 'returned' then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  if v_order.fulfilment_status = 'delivered' and p_status not in ('delivered', 'returned') then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  if v_order.fulfilment_status = 'shipped'
     and p_status in ('pending_confirmation', 'confirmed', 'processing', 'packed') then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  if v_order.fulfilment_status = 'packed'
     and p_status in ('pending_confirmation', 'confirmed', 'processing') then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  if v_order.fulfilment_status = 'processing'
     and p_status in ('pending_confirmation', 'confirmed') then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  if v_order.fulfilment_status = 'confirmed'
     and p_status = 'pending_confirmation' then
    raise exception 'INVALID_FULFILMENT_TRANSITION';
  end if;

  update public.orders
    set fulfilment_status = p_status
    where id = p_order_id;

  if p_note is not null and length(trim(p_note)) > 0 then
    update public.order_status_history
      set note = left(trim(p_note), 1000)
      where id = (
        select id from public.order_status_history
        where order_id = p_order_id
        order by created_at desc
        limit 1
      );
  end if;
end;
$$;

revoke all on function public.admin_update_fulfilment(uuid, public.fulfilment_status, text) from public;
revoke all on function public.admin_update_fulfilment(uuid, public.fulfilment_status, text) from anon;
grant execute on function public.admin_update_fulfilment(uuid, public.fulfilment_status, text) to authenticated;

-- 5. Customer cancellation / cancellation request RPC (service_role only, invoked after access verification)
create or replace function public.request_order_cancellation(
  p_order_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_clean_reason text := left(coalesce(nullif(trim(p_reason), ''), 'Customer requested cancellation'), 500);
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.fulfilment_status = 'cancelled' then
    return jsonb_build_object(
      'ok', true,
      'action', 'cancelled',
      'already_cancelled', true
    );
  end if;

  if v_order.payment_status = 'pending' then
    perform public.cancel_unpaid_order(p_order_id, v_clean_reason);
    update public.orders
      set cancellation_requested_at = coalesce(cancellation_requested_at, v_now),
          cancellation_reason = v_clean_reason,
          cancellation_request_status = 'approved',
          cancellation_reviewed_at = v_now
      where id = p_order_id;

    insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
    values (
      v_order.user_id,
      'order.customer_cancelled',
      'order',
      p_order_id::text,
      jsonb_build_object('payment_status', v_order.payment_status, 'fulfilment_status', v_order.fulfilment_status),
      jsonb_build_object('payment_status', 'failed', 'fulfilment_status', 'cancelled', 'reason', v_clean_reason)
    );

    return jsonb_build_object(
      'ok', true,
      'action', 'cancelled',
      'already_cancelled', false
    );
  end if;

  if v_order.payment_status = 'failed' then
    raise exception 'ORDER_ALREADY_CLOSED';
  end if;

  if v_order.fulfilment_status in ('shipped', 'delivered', 'returned') then
    raise exception 'CANCELLATION_NOT_ALLOWED_AFTER_DISPATCH';
  end if;

  if v_order.cancellation_request_status = 'requested' then
    return jsonb_build_object(
      'ok', true,
      'action', 'requested',
      'already_requested', true,
      'requested_at', v_order.cancellation_requested_at
    );
  end if;

  update public.orders
    set cancellation_requested_at = v_now,
        cancellation_reason = v_clean_reason,
        cancellation_request_status = 'requested',
        cancellation_reviewed_at = null,
        cancellation_reviewed_by = null
    where id = p_order_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    v_order.user_id,
    'order.cancellation_requested',
    'order',
    p_order_id::text,
    jsonb_build_object('fulfilment_status', v_order.fulfilment_status),
    jsonb_build_object('cancellation_request_status', 'requested', 'reason', v_clean_reason)
  );

  return jsonb_build_object(
    'ok', true,
    'action', 'requested',
    'already_requested', false,
    'requested_at', v_now
  );
end;
$$;

revoke all on function public.request_order_cancellation(uuid, text) from public;
revoke all on function public.request_order_cancellation(uuid, text) from anon, authenticated;
grant execute on function public.request_order_cancellation(uuid, text) to service_role;

-- 6. Admin cancellation request resolution RPC
create or replace function public.admin_resolve_cancellation_request(
  p_order_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_clean_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if p_decision = 'rejected' then
    update public.orders
      set cancellation_request_status = 'rejected',
          cancellation_reviewed_at = v_now,
          cancellation_reviewed_by = auth.uid()
      where id = p_order_id;

    insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
    values (
      auth.uid(),
      'order.cancellation_rejected',
      'order',
      p_order_id::text,
      jsonb_build_object('cancellation_request_status', v_order.cancellation_request_status),
      jsonb_build_object('cancellation_request_status', 'rejected', 'note', v_clean_note)
    );

    return jsonb_build_object('ok', true, 'decision', 'rejected');
  end if;

  if v_order.payment_status in ('paid', 'partially_refunded') then
    raise exception 'REFUND_REQUIRED_BEFORE_CANCEL';
  end if;

  perform public.admin_cancel_order(
    p_order_id,
    coalesce(v_clean_note, v_order.cancellation_reason, 'Cancellation request approved')
  );

  return jsonb_build_object('ok', true, 'decision', 'approved');
end;
$$;

revoke all on function public.admin_resolve_cancellation_request(uuid, text, text) from public;
revoke all on function public.admin_resolve_cancellation_request(uuid, text, text) from anon;
grant execute on function public.admin_resolve_cancellation_request(uuid, text, text) to authenticated;
