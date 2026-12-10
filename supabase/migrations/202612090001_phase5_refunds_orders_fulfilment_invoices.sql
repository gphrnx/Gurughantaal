-- Phase 5: Refund Reservation Lifecycle, Order State Transitions, Fulfilment & Invoices
-- Incremental, non-destructive migration.

-- ─────────────────────────────────────────────────────────────
-- 1. Refunds table enhancements (Phase 5A)
-- ─────────────────────────────────────────────────────────────
alter table public.refunds
  add column if not exists operation_state text not null default 'reserved',
  add column if not exists reconciliation_required boolean not null default false,
  add column if not exists reconciliation_reason text,
  add column if not exists provider_status text,
  add column if not exists last_error_code text,
  add column if not exists last_error_message text,
  add column if not exists reserved_at timestamptz,
  add column if not exists initiation_started_at timestamptz,
  add column if not exists attempt_count integer not null default 0,
  add column if not exists reconciliation_claimed_by text,
  add column if not exists reconciliation_claimed_at timestamptz;

-- Backfill operation_state for any historical rows based on status
update public.refunds
  set operation_state = case status
    when 'processed' then 'processed'
    when 'processing' then 'provider_pending'
    when 'failed' then 'failed'
    when 'cancelled' then 'failed'
    else 'reserved'
  end,
  reserved_at = coalesce(reserved_at, created_at)
  where operation_state = 'reserved'
    and (status <> 'initiated' or reserved_at is null);

alter table public.refunds
  drop constraint if exists refunds_operation_state_check;

alter table public.refunds
  add constraint refunds_operation_state_check
  check (
    operation_state in (
      'requested',
      'reserved',
      'initiation_in_progress',
      'outcome_unknown',
      'provider_pending',
      'processed',
      'failed',
      'reconciliation_required'
    )
  );

create index if not exists refunds_payment_status_idx
  on public.refunds (payment_id, status);

create index if not exists refunds_reconciliation_idx
  on public.refunds (operation_state, reconciliation_required, initiation_started_at)
  where operation_state in ('initiation_in_progress', 'outcome_unknown', 'provider_pending', 'reconciliation_required')
     or reconciliation_required = true;

-- ─────────────────────────────────────────────────────────────
-- 2. Invoice number sequence (Phase 5G)
-- ─────────────────────────────────────────────────────────────
create sequence if not exists public.invoice_number_seq start with 1001 increment by 1;

-- ─────────────────────────────────────────────────────────────
-- 3. admin_initiate_refund: transactional refund reservation (Phase 5B)
--    Canonical lock order: orders -> payments -> refunds
--    Commits BEFORE any external HTTP call to Razorpay.
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_initiate_refund(
  p_order_id uuid,
  p_payment_id uuid,
  p_amount_paise integer,
  p_reason text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_existing public.refunds%rowtype;
  v_committed integer := 0;
  v_now timestamptz := timezone('utc', now());
  v_key text;
  v_reason text;
  v_refund_id uuid;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_order_id is null or p_payment_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  if p_amount_paise is null or p_amount_paise <= 0 then
    raise exception 'INVALID_REFUND_AMOUNT';
  end if;

  v_reason := left(trim(coalesce(p_reason, '')), 500);
  if length(v_reason) = 0 then
    raise exception 'REFUND_REASON_REQUIRED';
  end if;

  v_key := nullif(trim(coalesce(p_idempotency_key, '')), '');
  if v_key is null then
    v_key := 'rfnd_op_' || replace(gen_random_uuid()::text, '-', '');
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  -- 2. Lock all payments for this order in deterministic order, then pick target
  perform 1 from public.payments
    where order_id = p_order_id
    order by created_at asc, id asc
    for update;

  select * into v_payment
    from public.payments
    where id = p_payment_id and order_id = p_order_id;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  -- 3. Lock all refunds for this payment in deterministic order
  perform 1 from public.refunds
    where payment_id = p_payment_id
    order by created_at asc, id asc
    for update;

  -- Check idempotency key if an operation with this key already exists
  select * into v_existing
    from public.refunds
    where idempotency_key = v_key;

  if found then
    if v_existing.order_id <> p_order_id
       or v_existing.payment_id <> p_payment_id
       or v_existing.amount_paise <> p_amount_paise then
      raise exception 'REFUND_IDEMPOTENCY_CONFLICT';
    end if;

    if v_existing.operation_state = 'processed' then
      return jsonb_build_object(
        'refund_id', v_existing.id,
        'idempotency_key', v_existing.idempotency_key,
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'payment_id', v_payment.id,
        'provider_payment_id', v_payment.provider_payment_id,
        'provider_refund_id', v_existing.provider_refund_id,
        'amount_paise', v_existing.amount_paise,
        'operation_state', v_existing.operation_state,
        'already_processed', true,
        'recover_only', false
      );
    end if;

    if v_existing.operation_state = 'provider_pending' then
      return jsonb_build_object(
        'refund_id', v_existing.id,
        'idempotency_key', v_existing.idempotency_key,
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'payment_id', v_payment.id,
        'provider_payment_id', v_payment.provider_payment_id,
        'provider_refund_id', v_existing.provider_refund_id,
        'amount_paise', v_existing.amount_paise,
        'operation_state', v_existing.operation_state,
        'already_pending', true,
        'recover_only', true
      );
    end if;

    if v_existing.operation_state = 'initiation_in_progress' then
      if v_existing.initiation_started_at is not null
         and v_existing.initiation_started_at > v_now - interval '30 seconds' then
        raise exception 'REFUND_IN_PROGRESS';
      end if;

      -- Stale initiation claim: transition to outcome_unknown and require recovery
      update public.refunds
        set operation_state = 'outcome_unknown',
            reconciliation_required = true,
            reconciliation_reason = 'STALE_INITIATION_CLAIM',
            attempt_count = attempt_count + 1
        where id = v_existing.id;

      return jsonb_build_object(
        'refund_id', v_existing.id,
        'idempotency_key', v_existing.idempotency_key,
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'payment_id', v_payment.id,
        'provider_payment_id', v_payment.provider_payment_id,
        'amount_paise', v_existing.amount_paise,
        'operation_state', 'outcome_unknown',
        'recover_only', true
      );
    end if;

    if v_existing.operation_state in ('outcome_unknown', 'reconciliation_required') then
      update public.refunds
        set attempt_count = attempt_count + 1
        where id = v_existing.id;

      return jsonb_build_object(
        'refund_id', v_existing.id,
        'idempotency_key', v_existing.idempotency_key,
        'order_id', v_order.id,
        'order_number', v_order.order_number,
        'payment_id', v_payment.id,
        'provider_payment_id', v_payment.provider_payment_id,
        'amount_paise', v_existing.amount_paise,
        'operation_state', v_existing.operation_state,
        'recover_only', true
      );
    end if;

    if v_existing.operation_state = 'failed' then
      raise exception 'REFUND_PREVIOUSLY_FAILED';
    end if;
  end if;

  -- Block new refund initiation if order has unresolved non-duplicate reconciliation issue
  -- (Excess duplicate captures must remain refundable so the operator can resolve them.)
  if v_order.reconciliation_required
     and v_payment.allocation_status <> 'excess_duplicate'
     and coalesce(v_order.reconciliation_reason, '') not like 'Unexpected second provider capture%' then
    raise exception 'ORDER_RECONCILIATION_REQUIRED';
  end if;

  if v_payment.provider_payment_id is null or char_length(trim(v_payment.provider_payment_id)) = 0 then
    raise exception 'PAYMENT_REFERENCE_MISSING';
  end if;

  if not v_payment.captured or v_payment.status not in ('paid', 'partially_refunded') then
    raise exception 'PAYMENT_NOT_REFUNDABLE';
  end if;

  -- Sum all processed + unresolved refund commitments (initiated/processing/processed)
  select coalesce(sum(amount_paise), 0)
    into v_committed
    from public.refunds
    where payment_id = p_payment_id
      and status in ('initiated', 'processing', 'processed');

  if v_committed + p_amount_paise > v_payment.amount_paise then
    raise exception 'REFUND_EXCEEDS_PAYMENT';
  end if;

  insert into public.refunds (
    order_id,
    payment_id,
    amount_paise,
    status,
    operation_state,
    reason,
    initiated_by,
    idempotency_key,
    reserved_at,
    initiation_started_at,
    attempt_count
  ) values (
    p_order_id,
    p_payment_id,
    p_amount_paise,
    'initiated',
    'initiation_in_progress',
    v_reason,
    auth.uid(),
    v_key,
    v_now,
    v_now,
    1
  )
  returning id into v_refund_id;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(),
    'refund.reserved',
    'order',
    p_order_id::text,
    jsonb_build_object('committed_paise', v_committed, 'payment_id', p_payment_id),
    jsonb_build_object(
      'refund_id', v_refund_id,
      'idempotency_key', v_key,
      'amount_paise', p_amount_paise,
      'operation_state', 'initiation_in_progress'
    )
  );

  return jsonb_build_object(
    'refund_id', v_refund_id,
    'idempotency_key', v_key,
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'payment_id', v_payment.id,
    'provider_payment_id', v_payment.provider_payment_id,
    'amount_paise', p_amount_paise,
    'remaining_after_reserve_paise', greatest(0, v_payment.amount_paise - (v_committed + p_amount_paise)),
    'operation_state', 'initiation_in_progress',
    'already_processed', false,
    'already_pending', false,
    'recover_only', false
  );
end;
$$;

revoke all on function public.admin_initiate_refund(uuid, uuid, integer, text, text) from public;
revoke all on function public.admin_initiate_refund(uuid, uuid, integer, text, text) from anon;
grant execute on function public.admin_initiate_refund(uuid, uuid, integer, text, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. admin_finalize_refund: transactional finalization (Phase 5C/5D)
--    Canonical lock order: orders -> payments -> refunds
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_finalize_refund(
  p_refund_id uuid,
  p_outcome text,
  p_provider_refund_id text default null,
  p_provider_status text default null,
  p_payload jsonb default '{}'::jsonb,
  p_error_code text default null,
  p_error_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_refund public.refunds%rowtype;
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_refunded integer := 0;
  v_committed integer := 0;
  v_next_payment_status public.payment_status;
  v_now timestamptz := timezone('utc', now());
  v_unresolved_dups integer := 0;
begin
  if current_user not in ('service_role', 'postgres')
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_outcome not in ('processed', 'provider_pending', 'failed', 'outcome_unknown', 'reconciliation_required') then
    raise exception 'INVALID_REFUND_OUTCOME';
  end if;

  select * into v_refund from public.refunds where id = p_refund_id;
  if not found then
    raise exception 'REFUND_NOT_FOUND';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_refund.order_id for update;
  -- 2. Lock payments
  perform 1 from public.payments where id = v_refund.payment_id for update;
  select * into v_payment from public.payments where id = v_refund.payment_id;
  -- 3. Lock all refunds for this payment
  perform 1 from public.refunds where payment_id = v_refund.payment_id order by created_at asc, id asc for update;
  select * into v_refund from public.refunds where id = p_refund_id;

  -- Idempotent replay of processed refund
  if v_refund.operation_state = 'processed' and p_outcome = 'processed' then
    select coalesce(sum(amount_paise), 0)
      into v_refunded
      from public.refunds
      where payment_id = v_payment.id and status = 'processed';

    return jsonb_build_object(
      'refund_id', v_refund.id,
      'operation_state', 'processed',
      'payment_status', v_payment.status,
      'refunded_total_paise', v_refunded,
      'already_processed', true
    );
  end if;

  -- Never regress an already processed refund
  if v_refund.operation_state = 'processed' and p_outcome <> 'processed' then
    raise exception 'REFUND_ALREADY_PROCESSED';
  end if;

  if p_outcome = 'processed' then
    if p_provider_refund_id is null or char_length(trim(p_provider_refund_id)) = 0 then
      raise exception 'INVALID_REFUND_REFERENCE';
    end if;

    update public.refunds
      set status = 'processed',
          operation_state = 'processed',
          provider_refund_id = trim(p_provider_refund_id),
          provider_status = coalesce(nullif(trim(p_provider_status), ''), 'processed'),
          provider_response = coalesce(p_payload, '{}'::jsonb),
          processed_at = coalesce(processed_at, v_now),
          reconciliation_required = false,
          reconciliation_reason = null,
          last_error_code = null,
          last_error_message = null
      where id = p_refund_id;

    select coalesce(sum(amount_paise), 0)
      into v_refunded
      from public.refunds
      where payment_id = v_payment.id and status = 'processed';

    v_next_payment_status := case
      when v_refunded >= v_payment.amount_paise then 'refunded'
      else 'partially_refunded'
    end;

    update public.payments set status = v_next_payment_status where id = v_payment.id;

    -- Refunding an excess duplicate capture does NOT mark the primary order refunded.
    if v_payment.is_primary_capture then
      update public.orders set payment_status = v_next_payment_status where id = v_order.id;
    elsif v_order.reconciliation_reason like 'Unexpected second provider capture%' then
      select count(*) into v_unresolved_dups
        from public.payments
        where order_id = v_order.id
          and is_primary_capture = false
          and status <> 'refunded';
      if v_unresolved_dups = 0 then
        update public.orders
          set reconciliation_required = false,
              reconciliation_resolved_at = v_now
          where id = v_order.id;
      end if;
    end if;

  elsif p_outcome = 'provider_pending' then
    update public.refunds
      set status = 'processing',
          operation_state = 'provider_pending',
          provider_refund_id = coalesce(nullif(trim(p_provider_refund_id), ''), provider_refund_id),
          provider_status = coalesce(nullif(trim(p_provider_status), ''), 'pending'),
          provider_response = coalesce(p_payload, '{}'::jsonb),
          reconciliation_required = false,
          reconciliation_reason = null
      where id = p_refund_id;
    v_next_payment_status := v_payment.status;

  elsif p_outcome = 'failed' then
    update public.refunds
      set status = 'failed',
          operation_state = 'failed',
          provider_refund_id = coalesce(nullif(trim(p_provider_refund_id), ''), provider_refund_id),
          provider_status = coalesce(nullif(trim(p_provider_status), ''), 'failed'),
          failure_reason = coalesce(nullif(trim(p_error_message), ''), 'Provider rejected refund'),
          last_error_code = left(coalesce(p_error_code, 'PROVIDER_REJECTED'), 80),
          last_error_message = left(coalesce(p_error_message, 'Provider rejected refund'), 500),
          provider_response = coalesce(p_payload, '{}'::jsonb),
          reconciliation_required = false,
          reconciliation_reason = null
      where id = p_refund_id;
    v_next_payment_status := v_payment.status;

  elsif p_outcome = 'outcome_unknown' then
    update public.refunds
      set status = 'initiated',
          operation_state = 'outcome_unknown',
          last_error_code = left(coalesce(p_error_code, 'PROVIDER_OUTCOME_UNKNOWN'), 80),
          last_error_message = left(coalesce(p_error_message, 'Provider outcome unknown'), 500),
          reconciliation_required = true,
          reconciliation_reason = left(coalesce(p_error_code, 'PROVIDER_OUTCOME_UNKNOWN'), 120),
          provider_response = coalesce(p_payload, '{}'::jsonb)
      where id = p_refund_id;
    v_next_payment_status := v_payment.status;

  else
    -- reconciliation_required
    update public.refunds
      set operation_state = 'reconciliation_required',
          reconciliation_required = true,
          reconciliation_reason = left(coalesce(p_error_code, 'RECONCILIATION_REQUIRED'), 120),
          last_error_code = left(coalesce(p_error_code, 'RECONCILIATION_REQUIRED'), 80),
          last_error_message = left(coalesce(p_error_message, 'Manual reconciliation required'), 500),
          provider_response = coalesce(p_payload, '{}'::jsonb)
      where id = p_refund_id;
    v_next_payment_status := v_payment.status;
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_committed
    from public.refunds
    where payment_id = v_payment.id and status in ('initiated', 'processing', 'processed');

  select coalesce(sum(amount_paise), 0)
    into v_refunded
    from public.refunds
    where payment_id = v_payment.id and status = 'processed';

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(),
    'refund.' || p_outcome,
    'order',
    v_order.id::text,
    jsonb_build_object('operation_state', v_refund.operation_state, 'payment_status', v_payment.status),
    jsonb_build_object(
      'refund_id', p_refund_id,
      'operation_state', p_outcome,
      'provider_refund_id', p_provider_refund_id,
      'amount_paise', v_refund.amount_paise,
      'payment_status', v_next_payment_status,
      'is_primary_capture', v_payment.is_primary_capture
    )
  );

  return jsonb_build_object(
    'refund_id', p_refund_id,
    'operation_state', p_outcome,
    'payment_status', v_next_payment_status,
    'refunded_total_paise', v_refunded,
    'committed_total_paise', v_committed,
    'remaining_paise', greatest(0, v_payment.amount_paise - v_committed),
    'already_processed', false
  );
end;
$$;

revoke all on function public.admin_finalize_refund(uuid, text, text, text, jsonb, text, text) from public;
revoke all on function public.admin_finalize_refund(uuid, text, text, text, jsonb, text, text) from anon;
grant execute on function public.admin_finalize_refund(uuid, text, text, text, jsonb, text, text) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 5. process_refund_webhook: hardened webhook refund rollup (Phase 5D)
--    Canonical lock order: orders -> payments -> refunds
-- ─────────────────────────────────────────────────────────────
drop function if exists public.process_refund_webhook(text, text, integer, jsonb);

create or replace function public.process_refund_webhook(
  p_provider_payment_id text,
  p_provider_refund_id text,
  p_amount_paise integer,
  p_payload jsonb default '{}'::jsonb,
  p_event_status text default 'processed'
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
  v_existing_refund public.refunds%rowtype;
  v_refunded integer := 0;
  v_next_status public.payment_status;
  v_logical_key text;
  v_now timestamptz := timezone('utc', now());
  v_unresolved_dups integer := 0;
begin
  if p_provider_payment_id is null or p_provider_refund_id is null or p_amount_paise is null or p_amount_paise <= 0 then
    return jsonb_build_object('processed', false, 'reason', 'INVALID_INPUT');
  end if;

  if p_event_status not in ('processed', 'failed', 'created') then
    return jsonb_build_object('processed', false, 'reason', 'UNSUPPORTED_REFUND_EVENT_STATUS');
  end if;

  select id, order_id into v_payment_id, v_order_id
    from public.payments
    where provider_payment_id = trim(p_provider_payment_id)
    limit 1;
  if not found then
    return jsonb_build_object('processed', false, 'reason', 'PAYMENT_NOT_FOUND');
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = v_order_id for update;
  -- 2. Lock payments
  select * into v_payment from public.payments where id = v_payment_id for update;
  -- 3. Lock all refunds for this payment
  perform 1 from public.refunds where payment_id = v_payment_id order by created_at asc, id asc for update;

  v_logical_key := coalesce(
    nullif(trim(p_payload->>'receipt'), ''),
    nullif(trim(p_payload->'notes'->>'logical_refund_key'), '')
  );

  -- Match by provider_refund_id first, then by logical idempotency key
  select * into v_existing_refund
    from public.refunds
    where provider_refund_id = trim(p_provider_refund_id)
    limit 1;

  if not found and v_logical_key is not null then
    select * into v_existing_refund
      from public.refunds
      where idempotency_key = v_logical_key
        and payment_id = v_payment.id
      limit 1;
  end if;

  if found then
    -- Amount mismatch check
    if v_existing_refund.amount_paise <> p_amount_paise then
      update public.refunds
        set operation_state = 'reconciliation_required',
            reconciliation_required = true,
            reconciliation_reason = 'WEBHOOK_AMOUNT_MISMATCH',
            provider_refund_id = coalesce(provider_refund_id, trim(p_provider_refund_id)),
            provider_response = coalesce(p_payload, '{}'::jsonb)
        where id = v_existing_refund.id;

      update public.orders
        set reconciliation_required = true,
            reconciliation_reason = coalesce(reconciliation_reason, 'REFUND_AMOUNT_MISMATCH'),
            reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
        where id = v_order.id;

      return jsonb_build_object(
        'processed', true,
        'reconciliation_required', true,
        'reason', 'WEBHOOK_AMOUNT_MISMATCH',
        'order_number', v_order.order_number
      );
    end if;

    -- Idempotent replay if already processed
    if v_existing_refund.status = 'processed' and p_event_status in ('processed', 'created') then
      return jsonb_build_object(
        'processed', true,
        'already_processed', true,
        'order_number', v_order.order_number,
        'payment_status', v_payment.status
      );
    end if;

    if p_event_status = 'failed' then
      if v_existing_refund.status <> 'processed' then
        update public.refunds
          set status = 'failed',
              operation_state = 'failed',
              provider_refund_id = coalesce(provider_refund_id, trim(p_provider_refund_id)),
              provider_status = 'failed',
              failure_reason = coalesce(p_payload->>'error_description', 'Refund failed at provider'),
              provider_response = coalesce(p_payload, '{}'::jsonb),
              reconciliation_required = false,
              reconciliation_reason = null
          where id = v_existing_refund.id;
      end if;

      return jsonb_build_object(
        'processed', true,
        'order_number', v_order.order_number,
        'payment_status', v_payment.status,
        'refund_status', 'failed'
      );
    end if;

    if p_event_status = 'created' then
      if v_existing_refund.status = 'initiated' then
        update public.refunds
          set status = 'processing',
              operation_state = 'provider_pending',
              provider_refund_id = coalesce(provider_refund_id, trim(p_provider_refund_id)),
              provider_status = 'pending',
              provider_response = coalesce(p_payload, '{}'::jsonb)
          where id = v_existing_refund.id;
      end if;

      return jsonb_build_object(
        'processed', true,
        'order_number', v_order.order_number,
        'payment_status', v_payment.status,
        'refund_status', 'processing'
      );
    end if;

    -- p_event_status = 'processed'
    update public.refunds
      set status = 'processed',
          operation_state = 'processed',
          provider_refund_id = coalesce(provider_refund_id, trim(p_provider_refund_id)),
          provider_status = 'processed',
          processed_at = coalesce(processed_at, v_now),
          provider_response = coalesce(p_payload, '{}'::jsonb),
          reconciliation_required = false,
          reconciliation_reason = null
      where id = v_existing_refund.id;
  else
    -- Unmatched provider refund (e.g., created directly in Razorpay Dashboard)
    if p_event_status = 'failed' then
      insert into public.refunds (
        order_id, payment_id, provider_refund_id, amount_paise, status, operation_state,
        reason, provider_status, provider_response, failure_reason
      ) values (
        v_payment.order_id, v_payment.id, trim(p_provider_refund_id), p_amount_paise,
        'failed', 'failed', 'Provider refund failed', 'failed', coalesce(p_payload, '{}'::jsonb),
        coalesce(p_payload->>'error_description', 'Refund failed at provider')
      );

      return jsonb_build_object(
        'processed', true,
        'order_number', v_order.order_number,
        'payment_status', v_payment.status,
        'refund_status', 'failed'
      );
    end if;

    insert into public.refunds (
      order_id, payment_id, provider_refund_id, amount_paise, status, operation_state,
      reason, provider_status, processed_at, provider_response
    ) values (
      v_payment.order_id,
      v_payment.id,
      trim(p_provider_refund_id),
      p_amount_paise,
      case when p_event_status = 'created' then 'processing'::public.refund_status else 'processed'::public.refund_status end,
      case when p_event_status = 'created' then 'provider_pending' else 'processed' end,
      'Refund recorded from payment provider webhook',
      case when p_event_status = 'created' then 'pending' else 'processed' end,
      case when p_event_status = 'processed' then v_now else null end,
      coalesce(p_payload, '{}'::jsonb)
    );
  end if;

  select coalesce(sum(amount_paise), 0)
    into v_refunded
    from public.refunds
    where payment_id = v_payment.id
      and status = 'processed';

  if v_refunded > v_payment.amount_paise then
    update public.orders
      set reconciliation_required = true,
          reconciliation_reason = 'REFUND_AMOUNT_EXCEEDS_PAYMENT',
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_order.id;
  end if;

  if v_refunded > 0 then
    v_next_status := case
      when v_refunded >= v_payment.amount_paise then 'refunded'
      else 'partially_refunded'
    end;

    update public.payments set status = v_next_status where id = v_payment.id;

    if v_payment.is_primary_capture then
      update public.orders set payment_status = v_next_status where id = v_payment.order_id;
    elsif v_order.reconciliation_reason like 'Unexpected second provider capture%' then
      select count(*) into v_unresolved_dups
        from public.payments
        where order_id = v_order.id
          and is_primary_capture = false
          and status <> 'refunded';
      if v_unresolved_dups = 0 then
        update public.orders
          set reconciliation_required = false,
              reconciliation_resolved_at = v_now
          where id = v_order.id;
      end if;
    end if;
  else
    v_next_status := v_payment.status;
  end if;

  return jsonb_build_object(
    'processed', true,
    'order_number', v_order.order_number,
    'payment_status', v_next_status,
    'refunded_total_paise', v_refunded,
    'is_primary_capture', v_payment.is_primary_capture
  );
end;
$$;

revoke all on function public.process_refund_webhook(text, text, integer, jsonb, text) from public;
revoke all on function public.process_refund_webhook(text, text, integer, jsonb, text) from anon, authenticated;
grant execute on function public.process_refund_webhook(text, text, integer, jsonb, text) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 6. claim_refund_reconciliation_candidates (Phase 5D)
-- ─────────────────────────────────────────────────────────────
create or replace function public.claim_refund_reconciliation_candidates(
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
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_now timestamptz := timezone('utc', now());
  v_cutoff timestamptz := v_now - make_interval(secs => greatest(30, coalesce(p_stale_seconds, 120)));
  v_refunds jsonb;
begin
  with candidates as (
    select r.id
      from public.refunds r
      where (
        r.operation_state in ('outcome_unknown', 'provider_pending', 'reconciliation_required')
        or (r.operation_state = 'initiation_in_progress' and r.initiation_started_at < v_cutoff)
      )
      and (r.reconciliation_claimed_at is null or r.reconciliation_claimed_at < v_cutoff)
      order by r.created_at asc
      limit v_limit
      for update of r skip locked
  ),
  claimed as (
    update public.refunds r
      set reconciliation_claimed_by = p_worker_id,
          reconciliation_claimed_at = v_now,
          attempt_count = r.attempt_count + 1
      from candidates c
      where r.id = c.id
      returning r.id, r.order_id, r.payment_id, r.provider_refund_id, r.amount_paise,
                r.status, r.operation_state, r.idempotency_key, r.attempt_count
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'refund_id', cl.id,
        'order_id', cl.order_id,
        'order_number', o.order_number,
        'payment_id', cl.payment_id,
        'provider_payment_id', p.provider_payment_id,
        'provider_refund_id', cl.provider_refund_id,
        'amount_paise', cl.amount_paise,
        'status', cl.status,
        'operation_state', cl.operation_state,
        'idempotency_key', cl.idempotency_key,
        'attempt_count', cl.attempt_count
      )
    ),
    '[]'::jsonb
  )
  into v_refunds
  from claimed cl
  join public.orders o on o.id = cl.order_id
  join public.payments p on p.id = cl.payment_id;

  return jsonb_build_object('refunds', v_refunds);
end;
$$;

revoke all on function public.claim_refund_reconciliation_candidates(text, integer, integer) from public;
revoke all on function public.claim_refund_reconciliation_candidates(text, integer, integer) from anon, authenticated;
grant execute on function public.claim_refund_reconciliation_candidates(text, integer, integer) to service_role;

-- ─────────────────────────────────────────────────────────────
-- 7. Order state transitions & fulfilment hardening (Phase 5E/5F)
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

-- ─────────────────────────────────────────────────────────────
-- 8. admin_upsert_shipment: 1-shipment-per-order atomic upsert (Phase 5F)
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_upsert_shipment(
  p_order_id uuid,
  p_courier_name text,
  p_tracking_number text,
  p_tracking_url text,
  p_status public.shipment_status,
  p_estimated_from date default null,
  p_estimated_to date default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_shipment public.shipments%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_url text := nullif(trim(coalesce(p_tracking_url, '')), '');
  v_courier text := nullif(trim(coalesce(p_courier_name, '')), '');
  v_tracking text := nullif(trim(coalesce(p_tracking_number, '')), '');
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_status is null then
    raise exception 'INVALID_SHIPMENT_STATUS';
  end if;

  if v_url is not null and v_url !~* '^https?://' then
    raise exception 'INVALID_TRACKING_URL';
  end if;

  -- 1. Lock orders
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.fulfilment_status = 'cancelled' then
    raise exception 'ORDER_CANCELLED';
  end if;

  if v_order.reconciliation_required then
    raise exception 'ORDER_RECONCILIATION_REQUIRED';
  end if;

  if v_order.payment_status not in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'ORDER_NOT_PAID';
  end if;

  insert into public.shipments (
    order_id,
    courier_name,
    tracking_number,
    tracking_url,
    status,
    estimated_delivery_from,
    estimated_delivery_to,
    shipped_at,
    delivered_at,
    created_by
  ) values (
    p_order_id,
    v_courier,
    v_tracking,
    v_url,
    p_status,
    p_estimated_from,
    p_estimated_to,
    case when p_status in ('picked_up', 'in_transit', 'out_for_delivery', 'delivered') then v_now else null end,
    case when p_status = 'delivered' then v_now else null end,
    auth.uid()
  )
  on conflict (order_id) do update
    set courier_name = excluded.courier_name,
        tracking_number = excluded.tracking_number,
        tracking_url = excluded.tracking_url,
        status = excluded.status,
        estimated_delivery_from = excluded.estimated_delivery_from,
        estimated_delivery_to = excluded.estimated_delivery_to,
        shipped_at = coalesce(
          public.shipments.shipped_at,
          case when excluded.status in ('picked_up', 'in_transit', 'out_for_delivery', 'delivered') then v_now else null end
        ),
        delivered_at = coalesce(
          public.shipments.delivered_at,
          case when excluded.status = 'delivered' then v_now else null end
        )
  returning * into v_shipment;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(),
    'shipment.upserted',
    'order',
    p_order_id::text,
    null,
    jsonb_build_object(
      'shipment_id', v_shipment.id,
      'status', v_shipment.status,
      'courier_name', v_shipment.courier_name,
      'tracking_number', v_shipment.tracking_number
    )
  );

  return jsonb_build_object(
    'shipment_id', v_shipment.id,
    'order_id', v_shipment.order_id,
    'status', v_shipment.status,
    'courier_name', v_shipment.courier_name,
    'tracking_number', v_shipment.tracking_number
  );
end;
$$;

revoke all on function public.admin_upsert_shipment(uuid, text, text, text, public.shipment_status, date, date) from public;
revoke all on function public.admin_upsert_shipment(uuid, text, text, text, public.shipment_status, date, date) from anon;
grant execute on function public.admin_upsert_shipment(uuid, text, text, text, public.shipment_status, date, date) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 9. issue_order_invoice: concurrency-safe invoice numbering (Phase 5G)
-- ─────────────────────────────────────────────────────────────
create or replace function public.issue_order_invoice(
  p_order_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_invoice public.invoices%rowtype;
  v_seq bigint;
  v_year text := to_char(timezone('Asia/Kolkata', now()), 'YYYY');
  v_number text;
begin
  if current_user not in ('service_role', 'postgres')
     and coalesce(current_setting('request.jwt.claim.role', true), '') <> 'service_role'
     and not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.payment_status not in ('paid', 'partially_refunded', 'refunded') then
    raise exception 'ORDER_NOT_PAID';
  end if;

  select * into v_invoice from public.invoices where order_id = p_order_id;
  if found then
    return jsonb_build_object(
      'id', v_invoice.id,
      'order_id', v_invoice.order_id,
      'invoice_number', v_invoice.invoice_number,
      'issued_at', v_invoice.issued_at,
      'already_issued', true
    );
  end if;

  v_seq := nextval('public.invoice_number_seq');
  v_number := 'GG-' || v_year || '-' || lpad(v_seq::text, 6, '0');

  insert into public.invoices (order_id, invoice_number, created_by)
  values (p_order_id, v_number, auth.uid())
  on conflict (order_id) do nothing;

  select * into v_invoice from public.invoices where order_id = p_order_id;

  return jsonb_build_object(
    'id', v_invoice.id,
    'order_id', v_invoice.order_id,
    'invoice_number', v_invoice.invoice_number,
    'issued_at', v_invoice.issued_at,
    'already_issued', false
  );
end;
$$;

revoke all on function public.issue_order_invoice(uuid) from public;
revoke all on function public.issue_order_invoice(uuid) from anon;
grant execute on function public.issue_order_invoice(uuid) to authenticated, service_role;
