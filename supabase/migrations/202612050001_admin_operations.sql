-- Vasudhaiva admin operations
-- Adds the server-side primitives the Super Admin module needs:
--   * dashboard metrics (staff-only, aggregated in the database)
--   * customer overview (staff-only)
--   * order cancellation for unpaid orders (staff-only)
--   * refund recording + payment status rollup (admin-only)
--   * audit logging helper (staff-only)
--   * coupon usage-count reconciliation when a reservation is released
--
-- Every function is SECURITY DEFINER, sets an empty search_path-safe
-- `search_path`, re-checks the caller's role and is granted only to
-- `authenticated`. No privileged key is required by the admin UI.

-- ─────────────────────────────────────────────────────────────
-- Coupon usage stays consistent with redemption state
-- ─────────────────────────────────────────────────────────────
create or replace function public.sync_coupon_usage_on_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'reserved' and new.status = 'released' then
    update public.coupons
      set usage_count = greatest(0, usage_count - 1)
      where id = new.coupon_id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_coupon_usage_on_release() from public;

drop trigger if exists coupon_redemptions_usage_sync on public.coupon_redemptions;
create trigger coupon_redemptions_usage_sync
after update of status on public.coupon_redemptions
for each row execute function public.sync_coupon_usage_on_release();

-- ─────────────────────────────────────────────────────────────
-- Audit logging
-- ─────────────────────────────────────────────────────────────
create or replace function public.log_admin_action(
  p_action text,
  p_entity_type text,
  p_entity_id text default null,
  p_before jsonb default null,
  p_after jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, p_before, p_after);
end;
$$;

revoke all on function public.log_admin_action(text, text, text, jsonb, jsonb) from public;
revoke all on function public.log_admin_action(text, text, text, jsonb, jsonb) from anon;
grant execute on function public.log_admin_action(text, text, text, jsonb, jsonb) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Dashboard metrics
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_dashboard_metrics(p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 30), 365));
  v_start timestamptz := timezone('utc', now()) - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
  v_gross_revenue bigint := 0;
  v_refunded_total bigint := 0;
  v_paid_orders bigint := 0;
  v_window_revenue bigint := 0;
  v_window_refunds bigint := 0;
  v_window_paid_orders bigint := 0;
  v_window_orders bigint := 0;
  v_pending_payment bigint := 0;
  v_customers bigint := 0;
  v_inventory_units bigint := 0;
  v_inventory_retail bigint := 0;
  v_low_stock bigint := 0;
  v_active_coupons bigint := 0;
  v_fulfilment jsonb := '{}'::jsonb;
  v_payment jsonb := '{}'::jsonb;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  select coalesce(sum(total_paise), 0)
    into v_gross_revenue
    from public.orders
    where payment_status in ('paid', 'partially_refunded', 'refunded');

  select coalesce(sum(amount_paise), 0)
    into v_refunded_total
    from public.refunds
    where status = 'processed';

  select count(*)
    into v_paid_orders
    from public.orders
    where payment_status in ('paid', 'partially_refunded');

  select coalesce(sum(total_paise), 0),
         count(*)
    into v_window_revenue, v_window_paid_orders
    from public.orders
    where paid_at >= v_start
      and payment_status in ('paid', 'partially_refunded', 'refunded');

  select coalesce(sum(amount_paise), 0)
    into v_window_refunds
    from public.refunds
    where status = 'processed' and processed_at >= v_start;

  select count(*)
    into v_window_orders
    from public.orders
    where placed_at >= v_start;

  select count(*)
    into v_pending_payment
    from public.orders
    where payment_status = 'pending';

  select count(*)
    into v_customers
    from public.profiles;

  select coalesce(sum(greatest(stock_available - stock_reserved, 0)), 0),
         coalesce(sum(greatest(stock_available - stock_reserved, 0) * price_paise), 0)
    into v_inventory_units, v_inventory_retail
    from public.product_variants
    where active = true;

  select count(*)
    into v_low_stock
    from public.product_variants
    where active = true
      and greatest(stock_available - stock_reserved, 0) <= low_stock_threshold;

  select count(*)
    into v_active_coupons
    from public.coupons
    where active = true
      and (expires_at is null or expires_at > timezone('utc', now()));

  select coalesce(jsonb_object_agg(fulfilment_status, total), '{}'::jsonb)
    into v_fulfilment
    from (
      select fulfilment_status, count(*)::bigint as total
      from public.orders
      group by fulfilment_status
    ) grouped;

  select coalesce(jsonb_object_agg(payment_status, total), '{}'::jsonb)
    into v_payment
    from (
      select payment_status, count(*)::bigint as total
      from public.orders
      group by payment_status
    ) grouped;

  return jsonb_build_object(
    'days', v_days,
    'gross_revenue_paise', v_gross_revenue,
    'refunded_paise', v_refunded_total,
    'net_revenue_paise', greatest(0, v_gross_revenue - v_refunded_total),
    'paid_orders', v_paid_orders,
    'window_revenue_paise', greatest(0, v_window_revenue - v_window_refunds),
    'window_paid_orders', v_window_paid_orders,
    'window_orders', v_window_orders,
    'average_order_paise',
      case when v_window_paid_orders > 0
        then round(greatest(0, v_window_revenue - v_window_refunds)::numeric / v_window_paid_orders)::bigint
        else 0
      end,
    'pending_payment_orders', v_pending_payment,
    'customers', v_customers,
    'inventory_units', v_inventory_units,
    'inventory_retail_paise', v_inventory_retail,
    'low_stock_variants', v_low_stock,
    'active_coupons', v_active_coupons,
    'fulfilment_counts', v_fulfilment,
    'payment_counts', v_payment
  );
end;
$$;

revoke all on function public.admin_dashboard_metrics(integer) from public;
revoke all on function public.admin_dashboard_metrics(integer) from anon;
grant execute on function public.admin_dashboard_metrics(integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Customer overview
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_customer_overview(p_limit integer default 200)
returns table (
  user_id uuid,
  full_name text,
  email text,
  phone text,
  roles text[],
  joined_at timestamptz,
  order_count bigint,
  paid_order_count bigint,
  lifetime_paid_paise bigint,
  last_order_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    p.id,
    p.full_name,
    p.email::text,
    p.phone,
    coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = p.id), '{}'::text[]),
    p.created_at,
    (select count(*) from public.orders o where o.user_id = p.id),
    (select count(*) from public.orders o where o.user_id = p.id and o.payment_status in ('paid', 'partially_refunded')),
    coalesce((select sum(o.total_paise) from public.orders o where o.user_id = p.id and o.payment_status in ('paid', 'partially_refunded')), 0),
    (select max(o.placed_at) from public.orders o where o.user_id = p.id)
  from public.profiles p
  order by 10 desc nulls last, 6 desc
  limit greatest(1, least(coalesce(p_limit, 200), 500));
end;
$$;

revoke all on function public.admin_customer_overview(integer) from public;
revoke all on function public.admin_customer_overview(integer) from anon;
grant execute on function public.admin_customer_overview(integer) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Cancel an unpaid order (staff)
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

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note, stock_after, created_by
    )
    select v_res.variant_id, v_res.quantity, 'reservation_release', 'order', p_order_id,
           'Reservation released by admin cancellation',
           greatest(0, stock_available), auth.uid()
    from public.product_variants where id = v_res.variant_id;
  end loop;

  update public.orders
    set fulfilment_status = 'cancelled',
        cancelled_at = timezone('utc', now()),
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

  update public.payments
    set status = 'failed', failed_at = timezone('utc', now()),
        error_description = coalesce(p_reason, error_description)
    where order_id = p_order_id and status = 'pending';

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
-- Update fulfilment + persist the internal note (staff)
-- ─────────────────────────────────────────────────────────────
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

  update public.orders
    set fulfilment_status = p_status,
        cancelled_at = case when p_status = 'cancelled' then timezone('utc', now()) else cancelled_at end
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

-- ─────────────────────────────────────────────────────────────
-- Record a provider-confirmed refund (admin)
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_record_refund(
  p_order_id uuid,
  p_payment_id uuid,
  p_provider_refund_id text,
  p_amount_paise integer,
  p_reason text,
  p_payload jsonb default '{}'::jsonb,
  p_status public.refund_status default 'processed'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_already integer := 0;
  v_total integer;
  v_status public.payment_status;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'INVALID_REFUND_AMOUNT';
  end if;
  if p_provider_refund_id is null or char_length(trim(p_provider_refund_id)) = 0 then
    raise exception 'INVALID_REFUND_REFERENCE';
  end if;
  if p_status not in ('initiated', 'processing', 'processed') then
    raise exception 'INVALID_REFUND_STATUS';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  select * into v_payment
    from public.payments
    where id = p_payment_id and order_id = p_order_id
    for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if v_payment.status not in ('paid', 'partially_refunded') then
    raise exception 'PAYMENT_NOT_REFUNDABLE';
  end if;

  if exists (select 1 from public.refunds where provider_refund_id = p_provider_refund_id) then
    raise exception 'REFUND_ALREADY_RECORDED';
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_already
    from public.refunds
    where payment_id = p_payment_id
      and status in ('initiated', 'processing', 'processed');

  if v_already + p_amount_paise > v_payment.amount_paise then
    raise exception 'REFUND_EXCEEDS_PAYMENT';
  end if;

  insert into public.refunds (
    order_id, payment_id, provider_refund_id, amount_paise, status, reason,
    initiated_by, provider_response, processed_at
  ) values (
    p_order_id, p_payment_id, p_provider_refund_id, p_amount_paise, p_status,
    coalesce(nullif(trim(p_reason), ''), 'Admin initiated refund'),
    auth.uid(), p_payload,
    case when p_status = 'processed' then timezone('utc', now()) else null end
  );

  v_total := v_already + p_amount_paise;

  if p_status = 'processed' then
    v_status := case
      when v_total >= v_payment.amount_paise then 'refunded'
      else 'partially_refunded'
    end;

    update public.payments set status = v_status where id = p_payment_id;
    update public.orders set payment_status = v_status where id = p_order_id;
  else
    v_status := v_payment.status;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'refund.recorded', 'order', p_order_id::text,
    jsonb_build_object('payment_status', v_order.payment_status),
    jsonb_build_object('payment_status', v_status, 'amount_paise', p_amount_paise,
                       'provider_refund_id', p_provider_refund_id, 'reason', p_reason,
                       'refund_status', p_status)
  );

  return jsonb_build_object(
    'refunded_total_paise', v_total,
    'remaining_paise', greatest(0, v_payment.amount_paise - v_total),
    'payment_status', v_status,
    'refund_status', p_status
  );
end;
$$;

revoke all on function public.admin_record_refund(uuid, uuid, text, integer, text, jsonb, public.refund_status) from public;
revoke all on function public.admin_record_refund(uuid, uuid, text, integer, text, jsonb, public.refund_status) from anon;
grant execute on function public.admin_record_refund(uuid, uuid, text, integer, text, jsonb, public.refund_status) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- Explicit write grants (RLS still decides row access)
-- ─────────────────────────────────────────────────────────────
-- Refunds are written only by public.admin_record_refund(), which re-checks the
-- administrator role and reconciles the provider reference. No direct DML.
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.coupons to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.product_variants to authenticated;
grant select, insert, update, delete on public.product_images to authenticated;
grant select, insert on public.inventory_movements to authenticated;

-- Staff may change fulfilment fields, but never payment status or totals:
-- those are written only by the service-role commerce functions. Column-level
-- grants stop a compromised staff session from marking an order paid.
grant select on public.orders to authenticated;
grant update (fulfilment_status, customer_note, cancelled_at) on public.orders to authenticated;
grant select, insert, update on public.shipments to authenticated;
grant select, update on public.contact_enquiries to authenticated;
grant select, insert, update on public.store_settings to authenticated;
grant select, insert, update, delete on public.content_pages to authenticated;
grant select, insert, update, delete on public.user_roles to authenticated;
grant select, update on public.profiles to authenticated;
