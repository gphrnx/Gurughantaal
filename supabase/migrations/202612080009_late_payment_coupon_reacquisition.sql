-- Phase 3B Step 5: Safe late payment coupon reacquisition in mark_payment_captured
-- Preserves canonical lock order:
--   orders -> payments -> stock_reservations (variant_id) ->
--   product_variants (variant_id) -> coupon_redemptions -> coupons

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
  v_order_id uuid;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_res public.stock_reservations%rowtype;
  v_item record;
  v_variant public.product_variants%rowtype;
  v_redemption public.coupon_redemptions%rowtype;
  v_coupon public.coupons%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_stock_before integer;
  v_stock_after integer;
  v_has_active boolean := false;
  v_explicitly_cancelled boolean := false;
  v_all_available boolean := true;
  v_shortage_sku text := null;
  v_unexpected_captures jsonb;
  v_coupon_issue text := null;
  v_customer_uses integer := 0;
  v_scope_matches boolean := true;
begin
  if p_provider_payment_id is null or char_length(trim(p_provider_payment_id)) = 0 then
    raise exception 'INVALID_PROVIDER_PAYMENT_ID';
  end if;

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

  -- Scenario E & F: Payment already captured
  if v_payment.status in ('paid', 'partially_refunded', 'refunded') then
    if v_payment.provider_payment_id is not distinct from p_provider_payment_id then
      return jsonb_build_object(
        'order_number', v_order.order_number,
        'already_processed', true,
        'confirmed', (v_order.fulfilment_status = 'confirmed'),
        'reconciliation_required', v_order.reconciliation_required
      );
    else
      v_unexpected_captures := coalesce(v_payment.raw_summary->'unexpected_captures', '[]'::jsonb) ||
        jsonb_build_array(jsonb_build_object(
          'provider_payment_id', p_provider_payment_id,
          'amount_paise', p_amount_paise,
          'method', p_method,
          'received_at', v_now,
          'payload', coalesce(p_payload, '{}'::jsonb)
        ));

      update public.payments
        set raw_summary = jsonb_set(
          coalesce(raw_summary, '{}'::jsonb),
          '{unexpected_captures}',
          v_unexpected_captures,
          true
        )
        where id = v_payment.id;

      update public.orders
        set reconciliation_required = true,
            reconciliation_reason = coalesce(
              nullif(reconciliation_reason, '') || '; ', ''
            ) || 'Unexpected second provider capture: ' || p_provider_payment_id,
            reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
        where id = v_order.id;

      insert into public.order_status_history (
        order_id, from_payment_status, to_payment_status,
        from_fulfilment_status, to_fulfilment_status, note
      ) values (
        v_order.id, v_order.payment_status, v_order.payment_status,
        v_order.fulfilment_status, v_order.fulfilment_status,
        'Unexpected second provider capture recorded for reconciliation: ' || p_provider_payment_id
      );

      return jsonb_build_object(
        'order_number', v_order.order_number,
        'already_processed', true,
        'duplicate_provider_capture', true,
        'confirmed', (v_order.fulfilment_status = 'confirmed'),
        'reconciliation_required', true
      );
    end if;
  end if;

  if p_amount_paise <> v_payment.amount_paise then
    raise exception 'PAYMENT_AMOUNT_MISMATCH';
  end if;

  -- Preserve captured payment evidence regardless of downstream state
  update public.payments
    set status = 'paid',
        provider_payment_id = p_provider_payment_id,
        method = coalesce(p_method, method),
        captured = true,
        captured_at = coalesce(captured_at, v_now),
        raw_summary = coalesce(p_payload, '{}'::jsonb)
    where id = v_payment.id;

  -- Scenario D: Explicitly cancelled order
  v_explicitly_cancelled := (
    v_order.fulfilment_status = 'cancelled'
    and (
      v_order.cancellation_source in ('admin', 'customer', 'payment_failed')
      or (
        v_order.cancellation_source is null
        and v_order.payment_status = 'failed'
        and not exists (
          select 1 from public.stock_reservations sr
          where sr.order_id = v_order.id and sr.status = 'expired'
        )
      )
    )
  );

  if v_explicitly_cancelled then
    update public.orders
      set payment_status = 'paid',
          paid_at = coalesce(paid_at, v_now),
          reconciliation_required = true,
          reconciliation_reason = 'Late payment captured on explicitly cancelled order',
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_order.id;

    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', false,
      'confirmed', false,
      'reconciliation_required', true,
      'reason', 'ORDER_EXPLICITLY_CANCELLED'
    );
  end if;

  -- 3. Lock stock_reservations
  select exists (
    select 1 from public.stock_reservations
    where order_id = v_order.id and status = 'active'
  ) into v_has_active;

  if v_has_active then
    -- Scenario A: Active reservation exists
    for v_res in
      select * from public.stock_reservations
      where order_id = v_order.id and status = 'active'
      order by variant_id asc
      for update
    loop
      select * into v_variant
        from public.product_variants
        where id = v_res.variant_id
        for update;

      v_stock_before := v_variant.stock_available;

      update public.product_variants
        set stock_available = stock_available - v_res.quantity,
            stock_reserved = stock_reserved - v_res.quantity
        where id = v_res.variant_id
        returning stock_available into v_stock_after;

      insert into public.inventory_movements (
        variant_id, delta, reason, reference_type, reference_id, note, stock_before, stock_after
      ) values (
        v_res.variant_id, -v_res.quantity, 'sale', 'order', v_order.id,
        'Stock consumed after successful payment', v_stock_before, v_stock_after
      );

      update public.stock_reservations
        set status = 'consumed', consumed_at = v_now
        where id = v_res.id;
    end loop;

    update public.coupon_redemptions
      set status = 'applied', applied_at = v_now
      where order_id = v_order.id and status = 'reserved';

    update public.orders
      set payment_status = 'paid',
          fulfilment_status = 'confirmed',
          paid_at = coalesce(paid_at, v_now),
          confirmed_at = coalesce(confirmed_at, v_now),
          reconciliation_required = false,
          reconciliation_reason = null
      where id = v_order.id;

    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', false,
      'confirmed', true,
      'reconciliation_required', false
    );
  end if;

  -- No active reservations: expired reservation path (Scenario B or Scenario C)
  perform 1 from public.stock_reservations
    where order_id = v_order.id
    order by variant_id asc
    for update;

  for v_item in
    select oi.variant_id, sum(oi.quantity)::integer as quantity
    from public.order_items oi
    where oi.order_id = v_order.id
    group by oi.variant_id
    order by oi.variant_id asc
  loop
    select * into v_variant
      from public.product_variants
      where id = v_item.variant_id
      for update;

    if not found or (v_variant.stock_available - v_variant.stock_reserved) < v_item.quantity then
      v_all_available := false;
      v_shortage_sku := coalesce(v_variant.sku, v_item.variant_id::text);
    end if;
  end loop;

  if not v_all_available then
    update public.orders
      set payment_status = 'paid',
          paid_at = coalesce(paid_at, v_now),
          reconciliation_required = true,
          reconciliation_reason = 'Insufficient stock on late payment capture (' || coalesce(v_shortage_sku, 'unknown') || ')',
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_order.id;

    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', false,
      'confirmed', false,
      'reconciliation_required', true,
      'reason', 'INSUFFICIENT_STOCK_ON_CAPTURE'
    );
  end if;

  -- 5 & 6. Check coupon reacquisition BEFORE deducting stock_available
  select * into v_redemption
    from public.coupon_redemptions
    where order_id = v_order.id
    for update;

  if found and v_redemption.status = 'released' then
    select * into v_coupon
      from public.coupons
      where id = v_redemption.coupon_id
      for update;

    if not found or v_coupon.active = false then
      v_coupon_issue := 'COUPON_DISABLED';
    elsif v_coupon.expires_at is not null and v_coupon.expires_at <= v_now then
      v_coupon_issue := 'COUPON_EXPIRED';
    elsif v_coupon.usage_limit is not null and v_coupon.usage_count >= v_coupon.usage_limit then
      v_coupon_issue := 'COUPON_EXHAUSTED';
    else
      select count(*) into v_customer_uses
      from public.coupon_redemptions
      where coupon_id = v_coupon.id
        and email = v_redemption.email
        and status in ('reserved', 'applied');

      if v_customer_uses >= v_coupon.per_customer_limit then
        v_coupon_issue := 'COUPON_PER_CUSTOMER_LIMIT';
      elsif coalesce(cardinality(v_coupon.applies_to_product_ids), 0) > 0
         or coalesce(cardinality(v_coupon.applies_to_category_ids), 0) > 0 then
        select exists (
          select 1
          from public.order_items oi
          join public.products p on p.id = oi.product_id
          where oi.order_id = v_order.id
            and (
              (coalesce(cardinality(v_coupon.applies_to_product_ids), 0) > 0
               and oi.product_id = any(v_coupon.applies_to_product_ids))
              or (coalesce(cardinality(v_coupon.applies_to_category_ids), 0) > 0
                  and p.category_id is not null
                  and p.category_id = any(v_coupon.applies_to_category_ids))
            )
        ) into v_scope_matches;

        if not v_scope_matches then
          v_coupon_issue := 'COUPON_SCOPE_CHANGED';
        end if;
      end if;
    end if;

    if v_coupon_issue is not null then
      -- Preserve captured payment and original order snapshot; do NOT exceed coupon limits
      -- or auto-confirm fulfilment. Flag for manual reconciliation.
      update public.orders
        set payment_status = 'paid',
            paid_at = coalesce(paid_at, v_now),
            reconciliation_required = true,
            reconciliation_reason = 'Late payment captured after coupon release: ' || v_coupon_issue,
            reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
        where id = v_order.id;

      insert into public.order_status_history (
        order_id, from_payment_status, to_payment_status,
        from_fulfilment_status, to_fulfilment_status, note
      ) values (
        v_order.id, v_order.payment_status, 'paid',
        v_order.fulfilment_status, v_order.fulfilment_status,
        'Late payment captured after coupon release (' || v_coupon_issue || '); flagged for reconciliation.'
      );

      return jsonb_build_object(
        'order_number', v_order.order_number,
        'already_processed', false,
        'confirmed', false,
        'reconciliation_required', true,
        'reason', v_coupon_issue
      );
    end if;

    -- Coupon usage remains available and valid: reacquire atomically
    update public.coupons
      set usage_count = usage_count + 1
      where id = v_coupon.id;

    update public.coupon_redemptions
      set status = 'applied', applied_at = v_now
      where id = v_redemption.id;
  elsif found and v_redemption.status = 'reserved' then
    update public.coupon_redemptions
      set status = 'applied', applied_at = v_now
      where id = v_redemption.id;
  end if;

  -- Scenario B: Sufficient inventory and valid coupon — reallocate stock atomically
  for v_item in
    select oi.variant_id, sum(oi.quantity)::integer as quantity
    from public.order_items oi
    where oi.order_id = v_order.id
    group by oi.variant_id
    order by oi.variant_id asc
  loop
    select * into v_variant
      from public.product_variants
      where id = v_item.variant_id;

    v_stock_before := v_variant.stock_available;

    update public.product_variants
      set stock_available = stock_available - v_item.quantity
      where id = v_item.variant_id
      returning stock_available into v_stock_after;

    insert into public.inventory_movements (
      variant_id, delta, reason, reference_type, reference_id, note, stock_before, stock_after
    ) values (
      v_item.variant_id, -v_item.quantity, 'sale', 'order', v_order.id,
      'Stock allocated on late payment capture after reservation expiry',
      v_stock_before, v_stock_after
    );

    update public.stock_reservations
      set status = 'consumed', consumed_at = v_now
      where order_id = v_order.id
        and variant_id = v_item.variant_id
        and status in ('expired', 'released');
  end loop;

  update public.orders
    set payment_status = 'paid',
        fulfilment_status = 'confirmed',
        paid_at = coalesce(paid_at, v_now),
        confirmed_at = coalesce(confirmed_at, v_now),
        reconciliation_required = false,
        reconciliation_reason = null
    where id = v_order.id;

  return jsonb_build_object(
    'order_number', v_order.order_number,
    'already_processed', false,
    'confirmed', true,
    'reconciliation_required', false,
    'late_capture_reallocated', true
  );
end;
$$;

revoke all on function public.mark_payment_captured(text, text, integer, text, jsonb) from public;
revoke all on function public.mark_payment_captured(text, text, integer, text, jsonb) from anon, authenticated;
grant execute on function public.mark_payment_captured(text, text, integer, text, jsonb) to service_role;
