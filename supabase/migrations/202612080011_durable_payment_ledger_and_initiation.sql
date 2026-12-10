-- Phase 4C/4E/4F: Durable Payment Initiation, Payment Ledger & Webhook Deduplication

-- 1. Extend payments table for durable initiation tracking & multi-capture ledger
alter table public.payments
  add column if not exists initiation_status text not null default 'provider_order_created',
  add column if not exists initiation_started_at timestamptz,
  add column if not exists initiation_attempts integer not null default 0,
  add column if not exists last_initiation_error text,
  add column if not exists is_primary_capture boolean not null default false,
  add column if not exists allocation_status text not null default 'unallocated',
  add column if not exists related_provider_order_id text,
  add column if not exists reconciliation_claimed_at timestamptz,
  add column if not exists reconciliation_claimed_by text;

alter table public.payments
  alter column initiation_status set default 'initiation_required';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_initiation_status_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_initiation_status_check
      check (initiation_status in (
        'initiation_required',
        'initiation_in_progress',
        'provider_order_created',
        'initiation_failed',
        'outcome_unknown',
        'reconciliation_required'
      )) not valid;
    alter table public.payments validate constraint payments_initiation_status_check;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_allocation_status_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_allocation_status_check
      check (allocation_status in (
        'unallocated',
        'allocated',
        'excess_duplicate',
        'cancelled_order',
        'stock_unavailable',
        'amount_mismatch',
        'currency_mismatch'
      )) not valid;
    alter table public.payments validate constraint payments_allocation_status_check;
  end if;
end;
$$;

-- Keep payments_provider_order_id_key (UNIQUE on provider_order_id) intact for
-- primary payment records and existing ON CONFLICT (provider_order_id) callers.
-- Additional/duplicate captures under the same Razorpay order store
-- related_provider_order_id = p_provider_order_id with provider_order_id = null.
create index if not exists payments_related_provider_order_idx
  on public.payments (related_provider_order_id)
  where related_provider_order_id is not null;

create unique index if not exists payments_provider_payment_unique_idx
  on public.payments (provider, provider_payment_id)
  where provider_payment_id is not null;

create unique index if not exists payments_one_active_pending_per_order_idx
  on public.payments (order_id)
  where status = 'pending'
    and initiation_status in (
      'initiation_required',
      'initiation_in_progress',
      'provider_order_created',
      'outcome_unknown'
    );

create index if not exists payments_reconciliation_scan_idx
  on public.payments (status, initiation_status, created_at)
  where status = 'pending' or allocation_status <> 'allocated';

-- Backfill allocation_status & is_primary_capture on existing paid payments
update public.payments p
  set is_primary_capture = true,
      allocation_status = case
        when o.confirmed_at is not null and o.fulfilment_status <> 'cancelled' then 'allocated'
        when o.fulfilment_status = 'cancelled' then 'cancelled_order'
        when o.reconciliation_required then 'stock_unavailable'
        else 'allocated'
      end
  from public.orders o
  where o.id = p.order_id
    and p.status in ('paid', 'partially_refunded', 'refunded')
    and p.is_primary_capture = false
    and p.allocation_status = 'unallocated';

-- Backfill any historical raw_summary.unexpected_captures into normalized payments rows
-- without altering or deleting original raw_summary evidence.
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
)
select
  p.order_id,
  p.provider,
  null,
  p.provider_order_id,
  trim(cap->>'provider_payment_id'),
  (cap->>'amount_paise')::integer,
  'INR',
  'paid'::public.payment_status,
  nullif(trim(cap->>'method'), ''),
  true,
  coalesce(nullif(cap->>'received_at', '')::timestamptz, p.captured_at, timezone('utc', now())),
  'provider_order_created',
  false,
  'excess_duplicate',
  jsonb_build_object(
    'migrated_from_payment_id', p.id,
    'migrated_at', timezone('utc', now()),
    'source_payload', coalesce(cap->'payload', '{}'::jsonb)
  )
from public.payments p,
  lateral jsonb_array_elements(coalesce(p.raw_summary->'unexpected_captures', '[]'::jsonb)) as cap
where jsonb_typeof(p.raw_summary->'unexpected_captures') = 'array'
  and nullif(trim(cap->>'provider_payment_id'), '') is not null
  and (cap->>'amount_paise') ~ '^[0-9]+$'
  and (cap->>'amount_paise')::integer > 0
on conflict (provider_payment_id) do nothing;

-- 2. Extend payment_events for durable retry & concurrency-safe claiming
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.payment_events'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%processing_status%'
  loop
    execute format('alter table public.payment_events drop constraint %I', v_conname);
  end loop;
end;
$$;

alter table public.payment_events
  add constraint payment_events_processing_status_check
  check (processing_status in ('received', 'processing', 'processed', 'ignored', 'failed'));

alter table public.payment_events
  add column if not exists retry_count integer not null default 0,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists next_retry_at timestamptz;

create index if not exists payment_events_retry_idx
  on public.payment_events (processing_status, next_retry_at, created_at)
  where processing_status in ('received', 'failed');

-- 3. Payment initiation lifecycle RPCs
create or replace function public.begin_payment_initiation(
  p_order_id uuid,
  p_idempotency_key text,
  p_stale_after_seconds integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.payments%rowtype;
  v_now timestamptz := timezone('utc', now());
begin
  select * into v_order
    from public.orders
    where id = p_order_id
    for update;

  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  if v_order.payment_status in ('paid', 'partially_refunded', 'refunded') then
    return jsonb_build_object(
      'action', 'already_paid',
      'order_number', v_order.order_number
    );
  end if;

  if v_order.reconciliation_required then
    return jsonb_build_object(
      'action', 'reconciliation_required',
      'order_number', v_order.order_number,
      'reason', v_order.reconciliation_reason
    );
  end if;

  if v_order.fulfilment_status = 'cancelled' then
    return jsonb_build_object(
      'action', 'order_cancelled',
      'order_number', v_order.order_number
    );
  end if;

  if v_order.reservation_expires_at is not null and v_order.reservation_expires_at < v_now then
    return jsonb_build_object(
      'action', 'order_expired',
      'order_number', v_order.order_number
    );
  end if;

  -- Lock any active/pending payment attempt for this order
  select * into v_payment
    from public.payments
    where order_id = v_order.id
      and status = 'pending'
    order by created_at desc
    limit 1
    for update;

  if found then
    if v_payment.provider_order_id is not null and v_payment.initiation_status = 'provider_order_created' then
      return jsonb_build_object(
        'action', 'reuse_existing',
        'payment_id', v_payment.id,
        'order_number', v_order.order_number,
        'provider_order_id', v_payment.provider_order_id,
        'amount_paise', v_payment.amount_paise,
        'currency', v_payment.currency
      );
    end if;

    if v_payment.initiation_status = 'initiation_in_progress'
       and v_payment.initiation_started_at is not null
       and v_payment.initiation_started_at > v_now - make_interval(secs => greatest(5, coalesce(p_stale_after_seconds, 30))) then
      return jsonb_build_object(
        'action', 'in_progress',
        'payment_id', v_payment.id,
        'order_number', v_order.order_number
      );
    end if;

    if v_payment.initiation_status in ('outcome_unknown', 'reconciliation_required', 'initiation_in_progress') then
      update public.payments
        set initiation_status = 'initiation_in_progress',
            initiation_started_at = v_now,
            initiation_attempts = initiation_attempts + 1,
            updated_at = v_now
        where id = v_payment.id;

      return jsonb_build_object(
        'action', 'recover_or_reconcile',
        'payment_id', v_payment.id,
        'order_number', v_order.order_number,
        'provider_order_id', v_payment.provider_order_id,
        'amount_paise', v_payment.amount_paise,
        'currency', v_payment.currency,
        'previous_status', v_payment.initiation_status
      );
    end if;

    -- Previous attempt had initiation_failed: reuse row for a clean retry
    update public.payments
      set initiation_status = 'initiation_in_progress',
          initiation_started_at = v_now,
          initiation_attempts = initiation_attempts + 1,
          last_initiation_error = null,
          idempotency_key = coalesce(nullif(trim(p_idempotency_key), ''), idempotency_key),
          updated_at = v_now
      where id = v_payment.id
      returning * into v_payment;

    return jsonb_build_object(
      'action', 'create_provider_order',
      'payment_id', v_payment.id,
      'order_number', v_order.order_number,
      'amount_paise', v_payment.amount_paise,
      'currency', v_payment.currency
    );
  end if;

  insert into public.payments (
    order_id,
    provider,
    amount_paise,
    currency,
    status,
    initiation_status,
    initiation_started_at,
    initiation_attempts,
    idempotency_key
  ) values (
    v_order.id,
    'razorpay',
    v_order.total_paise,
    'INR',
    'pending',
    'initiation_in_progress',
    v_now,
    1,
    coalesce(nullif(trim(p_idempotency_key), ''), 'pay:' || v_order.id::text || ':' || extract(epoch from v_now)::text)
  )
  on conflict (idempotency_key) do update
    set initiation_attempts = public.payments.initiation_attempts
  returning * into v_payment;

  if v_payment.provider_order_id is not null and v_payment.initiation_status = 'provider_order_created' then
    return jsonb_build_object(
      'action', 'reuse_existing',
      'payment_id', v_payment.id,
      'order_number', v_order.order_number,
      'provider_order_id', v_payment.provider_order_id,
      'amount_paise', v_payment.amount_paise,
      'currency', v_payment.currency
    );
  end if;

  return jsonb_build_object(
    'action', 'create_provider_order',
    'payment_id', v_payment.id,
    'order_number', v_order.order_number,
    'amount_paise', v_payment.amount_paise,
    'currency', v_payment.currency
  );
end;
$$;

create or replace function public.complete_payment_initiation(
  p_payment_id uuid,
  p_provider_order_id text,
  p_raw_summary jsonb default '{}'::jsonb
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
  if p_provider_order_id is null or char_length(trim(p_provider_order_id)) = 0 then
    raise exception 'INVALID_PROVIDER_ORDER_ID';
  end if;

  select * into v_payment
    from public.payments
    where id = p_payment_id
    for update;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  update public.payments
    set provider_order_id = trim(p_provider_order_id),
        initiation_status = 'provider_order_created',
        last_initiation_error = null,
        raw_summary = coalesce(raw_summary, '{}'::jsonb) || coalesce(p_raw_summary, '{}'::jsonb),
        updated_at = v_now
    where id = p_payment_id
    returning * into v_payment;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'provider_order_id', v_payment.provider_order_id,
    'initiation_status', v_payment.initiation_status
  );
end;
$$;

create or replace function public.fail_payment_initiation(
  p_payment_id uuid,
  p_initiation_status text,
  p_error_code text default null,
  p_error_description text default null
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
  if p_initiation_status not in ('initiation_failed', 'outcome_unknown', 'reconciliation_required') then
    raise exception 'INVALID_INITIATION_STATUS';
  end if;

  select * into v_payment
    from public.payments
    where id = p_payment_id
    for update;

  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if v_payment.provider_order_id is not null and v_payment.initiation_status = 'provider_order_created' then
    return jsonb_build_object(
      'payment_id', v_payment.id,
      'provider_order_id', v_payment.provider_order_id,
      'initiation_status', v_payment.initiation_status
    );
  end if;

  update public.payments
    set initiation_status = p_initiation_status,
        error_code = coalesce(nullif(trim(p_error_code), ''), error_code),
        error_description = coalesce(nullif(trim(p_error_description), ''), error_description),
        last_initiation_error = nullif(trim(coalesce(p_error_description, p_error_code, '')), ''),
        updated_at = v_now
    where id = p_payment_id
    returning * into v_payment;

  if p_initiation_status = 'reconciliation_required' then
    update public.orders
      set reconciliation_required = true,
          reconciliation_reason = coalesce(
            nullif(reconciliation_reason, '') || '; ', ''
          ) || 'Uncertain payment initiation: ' || coalesce(p_error_description, p_error_code, 'provider_outcome_unknown'),
          reconciliation_flagged_at = coalesce(reconciliation_flagged_at, v_now)
      where id = v_payment.order_id;
  end if;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'initiation_status', v_payment.initiation_status
  );
end;
$$;

-- 4. Durable webhook claiming & completion RPCs
create or replace function public.claim_webhook_event(
  p_provider text,
  p_event_id text,
  p_event_type text,
  p_provider_order_id text default null,
  p_provider_payment_id text default null,
  p_payload jsonb default '{}'::jsonb,
  p_signature_verified boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.payment_events%rowtype;
  v_inserted_id uuid;
  v_now timestamptz := timezone('utc', now());
begin
  insert into public.payment_events (
    provider,
    event_id,
    event_type,
    provider_order_id,
    provider_payment_id,
    payload,
    signature_verified,
    processing_status,
    last_attempt_at
  ) values (
    p_provider,
    p_event_id,
    p_event_type,
    p_provider_order_id,
    p_provider_payment_id,
    coalesce(p_payload, '{}'::jsonb),
    p_signature_verified,
    'processing',
    v_now
  )
  on conflict (provider, event_id) do nothing
  returning id into v_inserted_id;

  if v_inserted_id is not null then
    return jsonb_build_object('claimed', true, 'retry_count', 0, 'duplicate', false);
  end if;

  select * into v_event
    from public.payment_events
    where provider = p_provider
      and event_id = p_event_id
    for update;

  if v_event.processing_status in ('processed', 'ignored') then
    return jsonb_build_object('claimed', false, 'status', v_event.processing_status, 'duplicate', true);
  end if;

  if v_event.processing_status in ('received', 'failed') then
    update public.payment_events
      set processing_status = 'processing',
          retry_count = retry_count + 1,
          last_attempt_at = v_now,
          error_message = null
      where id = v_event.id
      returning * into v_event;

    return jsonb_build_object('claimed', true, 'retry_count', v_event.retry_count, 'duplicate', false);
  end if;

  -- Another worker is actively processing this event right now
  return jsonb_build_object('claimed', false, 'status', v_event.processing_status, 'duplicate', true);
end;
$$;

create or replace function public.complete_webhook_event(
  p_provider text,
  p_event_id text,
  p_status text,
  p_error_message text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := timezone('utc', now());
begin
  if p_status not in ('processed', 'ignored', 'failed') then
    raise exception 'INVALID_WEBHOOK_STATUS';
  end if;

  update public.payment_events
    set processing_status = p_status,
        processed_at = case when p_status in ('processed', 'ignored') then v_now else processed_at end,
        error_message = case when p_status = 'failed' then left(coalesce(p_error_message, 'unknown'), 500) else null end,
        next_retry_at = case
          when p_status = 'failed' then v_now + make_interval(secs => least(3600, 30 * power(2, least(retry_count, 6))::integer))
          else null
        end
    where provider = p_provider
      and event_id = p_event_id;
end;
$$;

revoke all on function public.begin_payment_initiation(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.begin_payment_initiation(uuid, text, integer) to service_role;

revoke all on function public.complete_payment_initiation(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_payment_initiation(uuid, text, jsonb) to service_role;

revoke all on function public.fail_payment_initiation(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fail_payment_initiation(uuid, text, text, text) to service_role;

revoke all on function public.claim_webhook_event(text, text, text, text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.claim_webhook_event(text, text, text, text, text, jsonb, boolean) to service_role;

revoke all on function public.complete_webhook_event(text, text, text, text) from public, anon, authenticated;
grant execute on function public.complete_webhook_event(text, text, text, text) to service_role;
