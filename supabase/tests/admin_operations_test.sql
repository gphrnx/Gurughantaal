-- Functional tests for the admin SQL surface.
-- Run after harness_stub.sql, both migrations and seed.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/admin_operations_test.sql

\set ON_ERROR_STOP on

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', 'admin@example.test', '{"full_name":"Admin User"}'),
  ('22222222-2222-4222-8222-222222222222', 'staff@example.test', '{"full_name":"Staff User"}'),
  ('33333333-3333-4333-8333-333333333333', 'customer@example.test', '{"full_name":"Customer User"}')
on conflict (id) do nothing;

insert into public.user_roles (user_id, role) values
  ('11111111-1111-4111-8111-111111111111', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'staff')
on conflict (user_id, role) do nothing;

insert into public.fragrances (id, slug, hindi_name, english_name, description, category, sort_order)
values ('44444444-4444-4444-8444-444444444444', 'test-fragrance', 'परीक्षण', 'Test Fragrance', 'Test fixture', 'woody', 99)
on conflict (slug) do nothing;

insert into public.products (id, fragrance_id, slug, product_type, status)
values ('55555555-5555-4555-8555-555555555555', '44444444-4444-4444-8444-444444444444', 'test-product', 'agarbatti', 'draft')
on conflict (slug) do nothing;

insert into public.product_variants (
  id, product_id, sku, pack_label, mrp_paise, price_paise, tax_rate_bps,
  stock_available, stock_reserved, low_stock_threshold
) values (
  '66666666-6666-4666-8666-666666666666', '55555555-5555-4555-8555-555555555555',
  'TEST-SKU-1', '50 g', 10000, 10000, 1200, 10, 0, 3
) on conflict (sku) do nothing;

-- Paid order for the refund flow.
insert into public.orders (
  id, order_number, user_id, customer_name, email, phone, payment_status,
  fulfilment_status, subtotal_paise, total_paise, paid_at
) values (
  '77777777-7777-4777-8777-777777777777', 'TEST-PAID-1',
  '33333333-3333-4333-8333-333333333333', 'Customer User', 'customer@example.test',
  '+919000000001', 'paid', 'confirmed', 10000, 10000, timezone('utc', now())
) on conflict (id) do nothing;

insert into public.payments (
  id, order_id, provider_order_id, provider_payment_id, amount_paise, status, captured, method, captured_at
) values (
  '88888888-8888-4888-8888-888888888888', '77777777-7777-4777-8777-777777777777',
  'order_test_paid', 'pay_test_paid', 10000, 'paid', true, 'upi', timezone('utc', now())
) on conflict (id) do nothing;

-- Unpaid order with an active reservation, for cancellation.
insert into public.orders (
  id, order_number, user_id, customer_name, email, phone, payment_status,
  fulfilment_status, subtotal_paise, total_paise, reservation_expires_at
) values (
  '99999999-9999-4999-8999-999999999999', 'TEST-PENDING-1',
  '33333333-3333-4333-8333-333333333333', 'Customer User', 'customer@example.test',
  '+919000000001', 'pending', 'pending_confirmation', 5000, 5000,
  timezone('utc', now()) + interval '15 minutes'
) on conflict (id) do nothing;

insert into public.stock_reservations (order_id, variant_id, quantity, status, expires_at)
values ('99999999-9999-4999-8999-999999999999', '66666666-6666-4666-8666-666666666666', 2, 'active',
        timezone('utc', now()) + interval '15 minutes')
on conflict (order_id, variant_id) do nothing;

update public.product_variants set stock_reserved = 2
where id = '66666666-6666-4666-8666-666666666666';

insert into public.payments (order_id, provider_order_id, amount_paise, status)
values ('99999999-9999-4999-8999-999999999999', 'order_test_pending', 5000, 'pending')
on conflict (provider_order_id) do nothing;

-- ── Metrics: staff allowed, customer denied ──────────────────
do $$
declare
  v_metrics jsonb;
  v_denied boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  v_metrics := public.admin_dashboard_metrics(30);

  if v_metrics is null then
    raise exception 'TEST FAILED: metrics returned null';
  end if;
  if (v_metrics->>'window_orders')::integer < 2 then
    raise exception 'TEST FAILED: expected at least two orders in the window, got %', v_metrics->>'window_orders';
  end if;
  if (v_metrics->>'inventory_units')::integer < 8 then
    raise exception 'TEST FAILED: inventory units not aggregated: %', v_metrics->>'inventory_units';
  end if;

  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  begin
    perform public.admin_dashboard_metrics(30);
  exception when others then
    v_denied := (sqlerrm = 'FORBIDDEN');
  end;
  if not v_denied then
    raise exception 'TEST FAILED: customer could read admin metrics';
  end if;
end;
$$;

-- ── Customer overview: staff allowed ─────────────────────────
do $$
declare
  v_rows integer;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  select count(*) into v_rows from public.admin_customer_overview(50);
  if v_rows < 3 then
    raise exception 'TEST FAILED: expected at least three profiles, got %', v_rows;
  end if;
end;
$$;

-- ── Cancel an unpaid order (staff) ───────────────────────────
do $$
declare
  v_ok boolean;
  v_status public.fulfilment_status;
  v_reserved integer;
  v_res_status public.reservation_status;
  v_audit integer;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  v_ok := public.admin_cancel_order('99999999-9999-4999-8999-999999999999', 'Customer requested cancellation');
  if not v_ok then
    raise exception 'TEST FAILED: cancel returned false';
  end if;

  select fulfilment_status into v_status from public.orders where id = '99999999-9999-4999-8999-999999999999';
  if v_status <> 'cancelled' then
    raise exception 'TEST FAILED: order not cancelled, status %', v_status;
  end if;

  select stock_reserved into v_reserved from public.product_variants where id = '66666666-6666-4666-8666-666666666666';
  if v_reserved <> 0 then
    raise exception 'TEST FAILED: reservation not released, reserved %', v_reserved;
  end if;

  select status into v_res_status from public.stock_reservations where order_id = '99999999-9999-4999-8999-999999999999';
  if v_res_status <> 'released' then
    raise exception 'TEST FAILED: reservation row status %', v_res_status;
  end if;

  select count(*) into v_audit from public.audit_logs where action = 'order.cancelled';
  if v_audit < 1 then
    raise exception 'TEST FAILED: cancellation was not audited';
  end if;
end;
$$;

-- ── Paid orders cannot be cancelled by staff ─────────────────
do $$
declare
  v_blocked boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  begin
    perform public.admin_cancel_order('77777777-7777-4777-8777-777777777777', 'should fail');
  exception when others then
    v_blocked := (sqlerrm = 'ORDER_ALREADY_PAID');
  end;
  if not v_blocked then
    raise exception 'TEST FAILED: paid order was cancellable';
  end if;
end;
$$;

-- ── Refunds require the admin role ───────────────────────────
do $$
declare
  v_blocked boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  begin
    perform public.admin_record_refund(
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
      'rfnd_staff_attempt', 1000, 'should fail', '{}'::jsonb
    );
  exception when others then
    v_blocked := (sqlerrm = 'FORBIDDEN');
  end;
  if not v_blocked then
    raise exception 'TEST FAILED: staff could record a refund';
  end if;
end;
$$;

-- ── Partial then full refund updates statuses ────────────────
do $$
declare
  v_result jsonb;
  v_payment public.payment_status;
  v_order public.payment_status;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

  v_result := public.admin_record_refund(
    '77777777-7777-4777-8777-777777777777',
    '88888888-8888-4888-8888-888888888888',
    'rfnd_test_1', 4000, 'Partial refund', '{"id":"rfnd_test_1"}'::jsonb
  );
  if (v_result->>'payment_status') <> 'partially_refunded' then
    raise exception 'TEST FAILED: expected partially_refunded, got %', v_result->>'payment_status';
  end if;
  if (v_result->>'remaining_paise')::integer <> 6000 then
    raise exception 'TEST FAILED: expected 6000 remaining, got %', v_result->>'remaining_paise';
  end if;

  v_result := public.admin_record_refund(
    '77777777-7777-4777-8777-777777777777',
    '88888888-8888-4888-8888-888888888888',
    'rfnd_test_2', 6000, 'Remainder refund', '{"id":"rfnd_test_2"}'::jsonb
  );
  if (v_result->>'payment_status') <> 'refunded' then
    raise exception 'TEST FAILED: expected refunded, got %', v_result->>'payment_status';
  end if;

  select status into v_payment from public.payments where id = '88888888-8888-4888-8888-888888888888';
  select payment_status into v_order from public.orders where id = '77777777-7777-4777-8777-777777777777';
  if v_payment <> 'refunded' or v_order <> 'refunded' then
    raise exception 'TEST FAILED: statuses not rolled up (% / %)', v_payment, v_order;
  end if;

  -- A third refund must be rejected.
  begin
    perform public.admin_record_refund(
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
      'rfnd_test_3', 1, 'Should fail', '{}'::jsonb
    );
    raise exception 'TEST FAILED: refund beyond captured amount was accepted';
  exception when others then
    if sqlerrm not in ('PAYMENT_NOT_REFUNDABLE', 'REFUND_EXCEEDS_PAYMENT') then
      raise;
    end if;
  end;

  -- Duplicate provider reference must be rejected.
  begin
    perform public.admin_record_refund(
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
      'rfnd_test_1', 1, 'Duplicate', '{}'::jsonb
    );
    raise exception 'TEST FAILED: duplicate provider refund was accepted';
  exception when others then
    if sqlerrm not in ('REFUND_ALREADY_RECORDED', 'PAYMENT_NOT_REFUNDABLE') then
      raise;
    end if;
  end;
end;
$$;

-- ── Coupon usage count reconciles when a reservation is released
do $$
declare
  v_usage integer;
begin
  insert into public.coupons (id, code, discount_type, discount_value, usage_limit, usage_count, active)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'TESTCOUPON', 'fixed', 1000, 10, 1, true)
  on conflict (code) do nothing;

  insert into public.orders (
    id, order_number, user_id, customer_name, email, phone, payment_status,
    fulfilment_status, subtotal_paise, total_paise, coupon_id, coupon_code
  ) values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'TEST-COUPON-1',
    '33333333-3333-4333-8333-333333333333', 'Customer User', 'customer@example.test',
    '+919000000001', 'pending', 'pending_confirmation', 5000, 5000,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'TESTCOUPON'
  ) on conflict (id) do nothing;

  insert into public.coupon_redemptions (coupon_id, order_id, user_id, email, discount_paise, status)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          '33333333-3333-4333-8333-333333333333', 'customer@example.test', 1000, 'reserved')
  on conflict (order_id) do nothing;

  update public.coupon_redemptions set status = 'released', released_at = timezone('utc', now())
  where order_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  select usage_count into v_usage from public.coupons where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_usage <> 0 then
    raise exception 'TEST FAILED: coupon usage_count did not decrement, got %', v_usage;
  end if;
end;
$$;

-- ── Audit helper: staff allowed, customer denied ─────────────
do $$
declare
  v_denied boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  begin
    perform public.log_admin_action('test.action', 'test', null, null, null);
  exception when others then
    v_denied := (sqlerrm = 'FORBIDDEN');
  end;
  if not v_denied then
    raise exception 'TEST FAILED: customer could write an audit log';
  end if;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  perform public.log_admin_action('test.action', 'test', null, null, '{"ok":true}'::jsonb);
end;
$$;

-- ── Privileges: authenticated may execute, anon may not ─────
do $$
declare
  v_anon_execute boolean;
begin
  if not has_function_privilege('authenticated', 'public.admin_dashboard_metrics(integer)', 'execute') then
    raise exception 'TEST FAILED: authenticated lacks admin_dashboard_metrics';
  end if;
  if not has_function_privilege('authenticated', 'public.admin_cancel_order(uuid,text)', 'execute') then
    raise exception 'TEST FAILED: authenticated lacks admin_cancel_order';
  end if;
  if not has_function_privilege('authenticated', 'public.admin_update_fulfilment(uuid,public.fulfilment_status,text)', 'execute') then
    raise exception 'TEST FAILED: authenticated lacks admin_update_fulfilment';
  end if;
  if not has_function_privilege('authenticated', 'public.admin_record_refund(uuid,uuid,text,integer,text,jsonb,public.refund_status)', 'execute') then
    raise exception 'TEST FAILED: authenticated lacks admin_record_refund';
  end if;
  if not has_function_privilege('authenticated', 'public.log_admin_action(text,text,text,jsonb,jsonb)', 'execute') then
    raise exception 'TEST FAILED: authenticated lacks log_admin_action';
  end if;

  select has_function_privilege('anon', 'public.admin_record_refund(uuid,uuid,text,integer,text,jsonb,public.refund_status)', 'execute')
    into v_anon_execute;
  if v_anon_execute then
    raise exception 'TEST FAILED: anon can execute admin_record_refund';
  end if;

  select has_function_privilege('anon', 'public.admin_update_fulfilment(uuid,public.fulfilment_status,text)', 'execute')
    into v_anon_execute;
  if v_anon_execute then
    raise exception 'TEST FAILED: anon can execute admin_update_fulfilment';
  end if;
end;
$$;

\echo 'admin_operations_test: all assertions passed'

-- ── RLS: roles are enforced for direct table access ─────────
set role authenticated;

select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);

do $$
declare
  v_rows integer;
begin
  update public.products set featured = true where slug = 'test-product';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'TEST FAILED: staff could not update a product through RLS';
  end if;

  if exists (select 1 from public.profiles where id <> '22222222-2222-4222-8222-222222222222' and id <> '11111111-1111-4111-8111-111111111111' and id <> '33333333-3333-4333-8333-333333333333') then
    raise exception 'TEST FAILED: staff saw unrelated profiles';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);

do $$
declare
  v_rows integer;
begin
  update public.products set featured = false where slug = 'test-product';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: customer updated a product through RLS';
  end if;

  if exists (select 1 from public.coupons) then
    raise exception 'TEST FAILED: customer could read coupons';
  end if;

  update public.orders set fulfilment_status = 'delivered' where id = '99999999-9999-4999-8999-999999999999';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'TEST FAILED: customer updated a cancelled order';
  end if;

  insert into public.product_images (product_id, url, position)
  values ('55555555-5555-4555-8555-555555555555', 'https://example.test/nope.webp', 99);

  raise exception 'TEST FAILED: customer inserted a product image';
exception when insufficient_privilege or check_violation then
  null;
end;
$$;

reset role;

\echo 'admin_operations_test: RLS assertions passed'

-- ── Direct DML cannot forge payment state or refunds ─────────
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);

do $$
declare
  v_rows integer;
  v_blocked boolean := false;
begin
  update public.orders
    set fulfilment_status = 'processing'
    where id = '77777777-7777-4777-8777-777777777777';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'TEST FAILED: staff could not update fulfilment through RLS';
  end if;

  begin
    update public.orders
      set payment_status = 'refunded'
      where id = '77777777-7777-4777-8777-777777777777';
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'TEST FAILED: staff could change payment_status directly';
  end if;
end;
$$;

select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

do $$
declare
  v_blocked boolean := false;
begin
  begin
    insert into public.refunds (order_id, payment_id, provider_refund_id, amount_paise, status, reason)
    values (
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
      'rfnd_direct_insert', 100, 'processed', 'should fail'
    );
  exception when insufficient_privilege then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'TEST FAILED: admin could insert a refund without the RPC';
  end if;
end;
$$;

reset role;

\echo 'admin_operations_test: write-privilege assertions passed'

-- ── A provider-processing refund does not mark the payment refunded ──
insert into public.orders (
  id, order_number, user_id, customer_name, email, phone, payment_status,
  fulfilment_status, subtotal_paise, total_paise, paid_at
) values (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'TEST-PAID-2',
  '33333333-3333-4333-8333-333333333333', 'Customer User', 'customer@example.test',
  '+919000000001', 'paid', 'confirmed', 5000, 5000, timezone('utc', now())
) on conflict (id) do nothing;

insert into public.payments (
  id, order_id, provider_order_id, provider_payment_id, amount_paise, status, captured, method, captured_at
) values (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'order_test_paid_2', 'pay_test_paid_2', 5000, 'paid', true, 'upi', timezone('utc', now())
) on conflict (id) do nothing;

do $$
declare
  v_result jsonb;
  v_payment public.payment_status;
  v_order public.payment_status;
  v_refund_status public.refund_status;
  v_processed timestamptz;
begin
  perform set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);

  v_result := public.admin_record_refund(
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    'rfnd_processing_1', 2000, 'Provider still processing', '{}'::jsonb, 'processing'
  );
  if (v_result->>'refund_status') <> 'processing' then
    raise exception 'TEST FAILED: expected refund_status processing, got %', v_result->>'refund_status';
  end if;

  select status, processed_at into v_refund_status, v_processed
  from public.refunds where provider_refund_id = 'rfnd_processing_1';
  if v_refund_status <> 'processing' or v_processed is not null then
    raise exception 'TEST FAILED: processing refund stored incorrectly (% / %)', v_refund_status, v_processed;
  end if;

  select status into v_payment from public.payments where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  select payment_status into v_order from public.orders where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  if v_payment <> 'paid' or v_order <> 'paid' then
    raise exception 'TEST FAILED: processing refund changed payment state (% / %)', v_payment, v_order;
  end if;
end;
$$;

\echo 'admin_operations_test: processing-refund assertions passed'

-- ── Fulfilment update persists its internal note (staff) ─────
do $$
declare
  v_status public.fulfilment_status;
  v_note text;
  v_denied boolean := false;
begin
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', false);
  perform public.admin_update_fulfilment(
    '77777777-7777-4777-8777-777777777777',
    'processing',
    'Packed for dispatch'
  );

  select fulfilment_status into v_status
  from public.orders where id = '77777777-7777-4777-8777-777777777777';
  if v_status <> 'processing' then
    raise exception 'TEST FAILED: fulfilment not updated, got %', v_status;
  end if;

  select note into v_note
  from public.order_status_history
  where order_id = '77777777-7777-4777-8777-777777777777'
  order by created_at desc
  limit 1;
  if v_note is distinct from 'Packed for dispatch' then
    raise exception 'TEST FAILED: status-history note missing, got %', v_note;
  end if;

  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  begin
    perform public.admin_update_fulfilment(
      '77777777-7777-4777-8777-777777777777',
      'delivered',
      'should fail'
    );
  exception when others then
    v_denied := (sqlerrm = 'FORBIDDEN');
  end;
  if not v_denied then
    raise exception 'TEST FAILED: customer could update fulfilment';
  end if;
end;
$$;

\echo 'admin_operations_test: fulfilment-note assertions passed'
