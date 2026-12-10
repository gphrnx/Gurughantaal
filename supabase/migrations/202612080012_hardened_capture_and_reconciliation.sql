-- Phase 4D/4E/4F/4G: Hardened Payment Capture, Out-of-Order Protection & Reconciliation Claiming

drop function if exists public.mark_payment_captured(text, text, integer, text, jsonb);

create or replace function public.mark_payment_captured(
  p_provider_order_id text,
  p_provider_payment_id text,
  p_amount_paise integer,
  p_method text,
  p_payload jsonb default '{}'::jsonb,
  p_currency text default 'INR'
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
  v_existing_capture public.payments%rowtype;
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
  v_coupon_issue text := null;
  v_customer_uses integer := 0;
  v_scope_matches boolean := true;
  v_currency text := upper(coalesce(nullif(trim(p_currency), ''), 'INR'));
  v_expected_amount integer;
begin
  if p_provider_payment_id is null or char_length(trim(p_provider_payment_id)) = 0 then
    raise exception 'INVALID_PROVIDER_PAYMENT_ID';
  end if;

  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'INVALID_PAYMENT_AMOUNT';
  end if;

  -- Locate order via provider_payment_id first (idempotent replay), then provider_order_id
  select order_id into v_order_id
    from public.payments
    where provider_payment_id = trim(p_provider_payment_id)
    limit 1;

  if not found then
    select order_id into v_order_id
      from public.payments
      where provider_order_id = p_provider_order_id
      order by created_at asc
      limit 1;
  end if;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  -- 2. Lock all payments for this order in deterministic order
  perform 1 from public.payments
    where order_id = v_order.id
    order by created_at asc, id asc
    for update;

  -- Scenario E: Exact provider_payment_id already recorded as captured
  select * into v_existing_capture
    from public.payments
    where provider_payment_id = trim(p_provider_payment_id)
      and status in ('paid', 'partially_refunded', 'refunded')
    limit 1;

  if found then
    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', true,
      'confirmed', (v_order.fulfilment_status = 'confirmed'),
      'reconciliation_required', v_order.reconciliation_required,
      'duplicate_provider_capture', (not v_existing_capture.is_primary_capture)
    );
  end if;

  -- Scenario F: Order already has a captured payment with a DIFFERENT provider_payment_id
  select * into v_existing_capture
    from public.payments
    where order_id = v_order.id
      and status in ('paid', 'partially_refunded', 'refunded')
    order by is_primary_capture desc, created_at asc
    limit 1;

  if found then
    insert into public.payments (
      order_id,
      provider,
      provider_order_id,
      related_provider_order_id,
      provider_payment_id,
      amount_paise,
      currency,
      status,
      method,
      captured,
      captured_at,
      initiation_status,
      is_primary_capture,
      allocation_status,
      raw_summary
    ) values (
      v_order.id,
      'razorpay',
      null,
      p_provider_order_id,
      trim(p_provider_payment_id),
      p_amount_paise,
      'INR',
      'paid',
      nullif(trim(p_method), ''),
      true,
      v_now,
      'provider_order_created',
      false,
      case when v_currency <> 'INR' then 'currency_mismatch' else 'excess_duplicate' end,
      coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
        'observed_currency', v_currency,
        'duplicate_capture_of', v_existing_capture.provider_payment_id
      )
    )
    on conflict (provider_payment_id) do nothing;

    update public.orders
      set reconciliation_required = true,
          reconciliation_reason = coalesce(
            nullif(reconciliation_reason, '') || '; ', ''
          ) || 'Unexpected second provider capture: ' || trim(p_provider_payment_id),
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_order.id;

    insert into public.order_status_history (
      order_id, from_payment_status, to_payment_status,
      from_fulfilment_status, to_fulfilment_status, note
    ) values (
      v_order.id, v_order.payment_status, v_order.payment_status,
      v_order.fulfilment_status, v_order.fulfilment_status,
      'Unexpected second provider capture recorded for reconciliation: ' || trim(p_provider_payment_id)
    );

    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', false,
      'duplicate_provider_capture', true,
      'confirmed', (v_order.fulfilment_status = 'confirmed'),
      'reconciliation_required', true,
      'reason', 'DUPLICATE_PROVIDER_CAPTURE'
    );
  end if;

  -- Primary capture path: locate the target pending/failed payment row for this provider_order_id
  select * into v_payment
    from public.payments
    where order_id = v_order.id
      and provider_order_id = p_provider_order_id
    order by created_at desc
    limit 1;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  v_expected_amount := v_payment.amount_paise;

  -- Currency or amount mismatch: preserve captured payment evidence, flag reconciliation, do NOT confirm fulfilment
  if v_currency <> 'INR' or p_amount_paise <> v_expected_amount then
    update public.payments
      set status = 'paid',
          provider_payment_id = trim(p_provider_payment_id),
          amount_paise = p_amount_paise,
          method = coalesce(nullif(trim(p_method), ''), method),
          captured = true,
          captured_at = coalesce(captured_at, v_now),
          initiation_status = 'provider_order_created',
          is_primary_capture = true,
          allocation_status = case when v_currency <> 'INR' then 'currency_mismatch' else 'amount_mismatch' end,
          raw_summary = coalesce(p_payload, '{}'::jsonb) || jsonb_build_object(
            'expected_amount_paise', v_expected_amount,
            'observed_amount_paise', p_amount_paise,
            'observed_currency', v_currency
          ),
          updated_at = v_now
      where id = v_payment.id;

    update public.orders
      set payment_status = 'paid',
          paid_at = coalesce(paid_at, v_now),
          reconciliation_required = true,
          reconciliation_reason = case
            when v_currency <> 'INR' then 'Currency mismatch on capture: expected INR, got ' || v_currency
            else 'Amount mismatch on capture: expected ' || v_expected_amount || ', got ' || p_amount_paise
          end,
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_order.id;

    insert into public.order_status_history (
      order_id, from_payment_status, to_payment_status,
      from_fulfilment_status, to_fulfilment_status, note
    ) values (
      v_order.id, v_order.payment_status, 'paid',
      v_order.fulfilment_status, v_order.fulfilment_status,
      'Captured payment flagged for reconciliation due to ' ||
        case when v_currency <> 'INR' then 'currency mismatch' else 'amount mismatch' end
    );

    return jsonb_build_object(
      'order_number', v_order.order_number,
      'already_processed', false,
      'confirmed', false,
      'reconciliation_required', true,
      'reason', case when v_currency <> 'INR' then 'PAYMENT_CURRENCY_MISMATCH' else 'PAYMENT_AMOUNT_MISMATCH' end
    );
  end if;

  -- Preserve captured payment evidence regardless of downstream stock/cancellation state
  update public.payments
    set status = 'paid',
        provider_payment_id = trim(p_provider_payment_id),
        method = coalesce(nullif(trim(p_method), ''), method),
        captured = true,
        captured_at = coalesce(captured_at, v_now),
        initiation_status = 'provider_order_created',
        is_primary_capture = true,
        raw_summary = coalesce(p_payload, '{}'::jsonb),
        updated_at = v_now
    where id = v_payment.id;

  -- Scenario D: Distinguish intentional cancellation from automatic expiry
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
    update public.payments
      set allocation_status = 'cancelled_order'
      where id = v_payment.id;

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

  -- 3. Lock stock_reservations for this order in deterministic variant_id order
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

    update public.payments
      set allocation_status = 'allocated'
      where id = v_payment.id;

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
    update public.payments
      set allocation_status = 'stock_unavailable'
      where id = v_payment.id;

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

  -- Revalidate coupon reacquisition BEFORE deducting stock (canonical lock order)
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
    elsif v_coupon.starts_at is not null and v_coupon.starts_at > v_now then
      v_coupon_issue := 'COUPON_NOT_STARTED';
    elsif v_coupon.expires_at is not null and v_coupon.expires_at <= v_now then
      v_coupon_issue := 'COUPON_EXPIRED';
    elsif v_coupon.usage_limit is not null and v_coupon.usage_count >= v_coupon.usage_limit then
      v_coupon_issue := 'COUPON_EXHAUSTED';
    else
      select count(*)::integer into v_customer_uses
        from public.coupon_redemptions
        where coupon_id = v_coupon.id
          and email = v_redemption.email
          and status in ('reserved', 'applied');
      if v_customer_uses >= v_coupon.per_customer_limit then
        v_coupon_issue := 'COUPON_PER_CUSTOMER_LIMIT';
      end if;

      if v_coupon_issue is null
         and (coalesce(cardinality(v_coupon.applies_to_product_ids), 0) > 0
              or coalesce(cardinality(v_coupon.applies_to_category_ids), 0) > 0) then
        select exists (
          select 1
          from public.order_items oi
          join public.products p on p.id = oi.product_id
          where oi.order_id = v_order.id
            and (
              (coalesce(cardinality(v_coupon.applies_to_product_ids), 0) > 0
                and oi.product_id = any(v_coupon.applies_to_product_ids))
              or
              (coalesce(cardinality(v_coupon.applies_to_category_ids), 0) > 0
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
      update public.payments
        set allocation_status = 'unallocated'
        where id = v_payment.id;

      update public.orders
        set payment_status = 'paid',
            paid_at = coalesce(paid_at, v_now),
            reconciliation_required = true,
            reconciliation_reason = 'Coupon ' || coalesce(v_order.coupon_code, '') || ' unavailable on late payment capture (' || v_coupon_issue || ')',
            reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
        where id = v_order.id;

      insert into public.order_status_history (
        order_id, from_payment_status, to_payment_status,
        from_fulfilment_status, to_fulfilment_status, note
      ) values (
        v_order.id, v_order.payment_status, 'paid',
        v_order.fulfilment_status, v_order.fulfilment_status,
        'Late payment captured; coupon reacquisition blocked (' || v_coupon_issue || ')'
      );

      return jsonb_build_object(
        'order_number', v_order.order_number,
        'already_processed', false,
        'confirmed', false,
        'reconciliation_required', true,
        'reason', v_coupon_issue
      );
    end if;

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

  -- Scenario B: Sufficient inventory and valid coupon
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

  update public.payments
    set allocation_status = 'allocated'
    where id = v_payment.id;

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

-- Record payment.authorized without marking captured or reverting a paid order
create or replace function public.record_payment_authorized(
  p_provider_order_id text,
  p_provider_payment_id text,
  p_method text default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_payment
    from public.payments
    where provider_order_id = p_provider_order_id
      and status = 'pending'
    order by created_at desc
    limit 1
    for update;

  if not found then
    return jsonb_build_object('updated', false, 'reason', 'NO_PENDING_PAYMENT');
  end if;

  update public.payments
    set provider_payment_id = coalesce(provider_payment_id, nullif(trim(p_provider_payment_id), '')),
        method = coalesce(nullif(trim(p_method), ''), method),
        authorized_at = coalesce(authorized_at, v_now),
        raw_summary = coalesce(raw_summary, '{}'::jsonb) || jsonb_build_object('authorized_payload', coalesce(p_payload, '{}'::jsonb)),
        updated_at = v_now
    where id = v_payment.id;

  return jsonb_build_object('updated', true, 'payment_id', v_payment.id);
end;
$$;

-- Harden mark_payment_failed against out-of-order delivery after capture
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
  v_has_paid boolean := false;
begin
  select order_id into v_order_id
    from public.payments
    where provider_order_id = p_provider_order_id
    order by created_at asc
    limit 1;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  -- 2. Lock all payments for this order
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
        failed_at = coalesce(failed_at, timezone('utc', now())),
        error_description = coalesce(p_reason, error_description),
        updated_at = timezone('utc', now())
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

  update public.coupon_redemptions
    set status = 'released', released_at = timezone('utc', now())
    where order_id = v_order.id and status = 'reserved';

  return jsonb_build_object('order_number', v_order.order_number, 'already_paid', false);
end;
$$;

-- Claim reconciliation candidates safely with SKIP LOCKED for multi-worker safety
create or replace function public.claim_reconciliation_candidates(
  p_worker_id text,
  p_limit integer default 20,
  p_stale_seconds integer default 120
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_stale_interval interval := make_interval(secs => greatest(15, coalesce(p_stale_seconds, 120)));
  v_payments jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
begin
  with claimed_payments as (
    select p.id
    from public.payments p
    join public.orders o on o.id = p.order_id
    where p.status = 'pending'
      and (
        p.initiation_status in ('outcome_unknown', 'initiation_in_progress')
        or (p.initiation_status = 'provider_order_created' and p.created_at < v_now - v_stale_interval)
      )
      and (
        p.reconciliation_claimed_at is null
        or p.reconciliation_claimed_at < v_now - interval '5 minutes'
      )
    order by p.created_at asc
    limit v_limit
    for update of p skip locked
  ),
  updated_payments as (
    update public.payments p
      set reconciliation_claimed_at = v_now,
          reconciliation_claimed_by = left(coalesce(nullif(trim(p_worker_id), ''), 'reconciler'), 80),
          updated_at = v_now
      from claimed_payments cp
      join public.orders o on o.id = (select order_id from public.payments where id = cp.id)
      where p.id = cp.id
      returning
        p.id as payment_id,
        p.order_id,
        o.order_number,
        p.provider_order_id,
        p.amount_paise,
        p.currency,
        p.initiation_status,
        p.created_at
  )
  select coalesce(jsonb_agg(to_jsonb(up)), '[]'::jsonb)
    into v_payments
    from updated_payments up;

  with claimed_events as (
    select pe.id
    from public.payment_events pe
    where pe.provider = 'razorpay'
      and pe.signature_verified = true
      and pe.processing_status in ('received', 'failed')
      and pe.retry_count < 5
      and (pe.next_retry_at is null or pe.next_retry_at <= v_now)
      and pe.created_at < v_now - interval '15 seconds'
    order by pe.created_at asc
    limit v_limit
    for update skip locked
  ),
  updated_events as (
    update public.payment_events pe
      set processing_status = 'processing',
          retry_count = pe.retry_count + 1,
          last_attempt_at = v_now
      from claimed_events ce
      where pe.id = ce.id
      returning
        pe.id,
        pe.event_id,
        pe.event_type,
        pe.provider_order_id,
        pe.provider_payment_id,
        pe.payload,
        pe.retry_count
  )
  select coalesce(jsonb_agg(to_jsonb(ue)), '[]'::jsonb)
    into v_events
    from updated_events ue;

  return jsonb_build_object(
    'claimed_at', v_now,
    'payments', v_payments,
    'events', v_events
  );
end;
$$;

revoke all on function public.mark_payment_captured(text, text, integer, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.mark_payment_captured(text, text, integer, text, jsonb, text) to service_role;

revoke all on function public.record_payment_authorized(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_payment_authorized(text, text, text, jsonb) to service_role;

revoke all on function public.mark_payment_failed(text, text) from public, anon, authenticated;
grant execute on function public.mark_payment_failed(text, text) to service_role;

revoke all on function public.claim_reconciliation_candidates(text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_reconciliation_candidates(text, integer, integer) to service_role;
