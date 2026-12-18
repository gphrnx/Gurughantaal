-- Cash on Delivery (COD) support:
-- 1. confirm_cod_order(p_order_id): marks order as COD, confirms fulfilment, consumes stock reservations,
--    records sale inventory movements, and consumes coupon redemption.
-- 2. admin_mark_cod_paid(p_order_id, p_note): allows staff to mark a COD order as paid when cash is collected.
-- 3. admin_update_fulfilment: allow COD orders to advance fulfilment while payment_status is pending.

create or replace function public.confirm_cod_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_res public.stock_reservations%rowtype;
  v_variant public.product_variants%rowtype;
  v_avail_after integer;
  v_res_after integer;
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.payment_method = 'cod' and v_order.fulfilment_status <> 'pending_confirmation' then
    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_confirmed', true
    );
  end if;

  if v_order.fulfilment_status = 'cancelled' then
    raise exception 'ORDER_CANCELLED';
  end if;

  update public.orders
    set payment_method = 'cod',
        fulfilment_status = 'confirmed',
        confirmed_at = coalesce(confirmed_at, v_now),
        reservation_expires_at = null,
        updated_at = v_now
    where id = v_order.id
    returning * into v_order;

  for v_res in
    select * from public.stock_reservations
    where order_id = v_order.id and status = 'active'
    order by variant_id asc
    for update
  loop
    select * into v_variant from public.product_variants where id = v_res.variant_id for update;

    update public.product_variants
      set stock_available = greatest(0, stock_available - v_res.quantity),
          stock_reserved = greatest(0, stock_reserved - v_res.quantity)
      where id = v_res.variant_id
      returning stock_available, stock_reserved into v_avail_after, v_res_after;

    update public.stock_reservations
      set status = 'consumed', consumed_at = v_now
      where id = v_res.id;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note,
      stock_before, stock_after, stock_reserved_before, stock_reserved_after
    ) values (
      v_res.variant_id, -v_res.quantity, 'sale', 'order', v_order.id,
      'Cash on Delivery order confirmed ' || v_order.order_number,
      v_variant.stock_available, v_avail_after, v_variant.stock_reserved, v_res_after
    );

    perform public.sync_variant_low_stock_alert(v_res.variant_id);
  end loop;

  update public.coupon_redemptions
    set status = 'consumed', consumed_at = v_now
    where order_id = v_order.id and status = 'reserved';

  insert into public.order_status_history (
    order_id, to_payment_status, to_fulfilment_status, note
  ) values (
    v_order.id, 'pending', 'confirmed', 'Cash on Delivery order confirmed'
  );

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'already_confirmed', false
  );
end;
$$;

revoke all on function public.confirm_cod_order(uuid) from public;
grant execute on function public.confirm_cod_order(uuid) to service_role;

create or replace function public.admin_mark_cod_paid(
  p_order_id uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.payment_method <> 'cod' then
    raise exception 'NOT_COD_ORDER';
  end if;

  if v_order.fulfilment_status = 'cancelled' then
    raise exception 'ORDER_CANCELLED';
  end if;

  if v_order.payment_status = 'paid' then
    return;
  end if;

  update public.orders
    set payment_status = 'paid',
        paid_at = coalesce(paid_at, v_now),
        updated_at = v_now
    where id = v_order.id;

  insert into public.order_status_history (
    order_id, to_payment_status, note, changed_by
  ) values (
    v_order.id, 'paid', coalesce(nullif(trim(p_note), ''), 'Cash on Delivery payment collected'), auth.uid()
  );

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, details
  ) values (
    auth.uid(), 'order.cod_paid', 'order', v_order.id,
    jsonb_build_object('order_number', v_order.order_number, 'amount_paise', v_order.total_paise)
  );
end;
$$;

revoke all on function public.admin_mark_cod_paid(uuid, text) from public;
grant execute on function public.admin_mark_cod_paid(uuid, text) to authenticated;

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

  -- Unpaid online orders cannot enter fulfilment (COD orders can advance while payment is pending)
  if v_order.payment_method <> 'cod'
     and v_order.payment_status not in ('paid', 'partially_refunded', 'refunded')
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
    set fulfilment_status = p_status,
        confirmed_at = case when p_status = 'confirmed' and confirmed_at is null then timezone('utc', now()) else confirmed_at end
    where id = p_order_id;

  insert into public.order_status_history (
    order_id, to_fulfilment_status, note, changed_by
  ) values (
    p_order_id, p_status, nullif(trim(coalesce(p_note, '')), ''), auth.uid()
  );

  insert into public.audit_logs (
    actor_id, action, entity_type, entity_id, details
  ) values (
    auth.uid(), 'order.fulfilment_updated', 'order', p_order_id,
    jsonb_build_object('status', p_status, 'note', nullif(trim(coalesce(p_note, '')), ''))
  );
end;
$$;
