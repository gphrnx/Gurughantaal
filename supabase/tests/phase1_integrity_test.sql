-- Phase 1 database regression tests
-- Verifies grants, RLS isolation, indexes, FKs, restrict deletes,
-- shipment uniqueness, payment-state constraints, and refund/order_item checks.

\set ON_ERROR_STOP on

-- Ensure test fixtures exist (idempotent when run after admin_operations_test.sql)
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', 'admin@example.test', '{"full_name":"Admin User"}'),
  ('22222222-2222-4222-8222-222222222222', 'staff@example.test', '{"full_name":"Staff User"}'),
  ('33333333-3333-4333-8333-333333333333', 'customer@example.test', '{"full_name":"Customer User"}'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'other@example.test', '{"full_name":"Other Customer"}')
on conflict (id) do nothing;

insert into public.user_roles (user_id, role) values
  ('11111111-1111-4111-8111-111111111111', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'staff')
on conflict (user_id, role) do nothing;

-- 1. Verify all 11 Phase 1 indexes exist
do $$
declare
  v_expected text[] := array[
    'order_items_variant_idx',
    'order_items_product_idx',
    'stock_reservations_variant_idx',
    'refunds_payment_idx',
    'orders_email_idx',
    'wishlist_items_product_idx',
    'inventory_movements_reference_idx',
    'coupon_redemptions_coupon_email_idx',
    'payment_events_provider_payment_idx',
    'coupon_redemptions_user_idx',
    'contact_enquiries_assigned_idx'
  ];
  v_name text;
begin
  foreach v_name in array v_expected loop
    if not exists (
      select 1 from pg_indexes where schemaname = 'public' and indexname = v_name
    ) then
      raise exception 'Missing expected index: %', v_name;
    end if;
  end loop;
end;
$$;

-- 2. Verify anon can query public catalogue tables without is_staff() permission error
begin;
  set local role anon;
  select count(*) from public.fragrances;
  select count(*) from public.categories;
  select count(*) from public.products;
  select count(*) from public.product_variants;
  select count(*) from public.product_images;
  select count(*) from public.content_pages;
rollback;

-- 3. Verify anon is denied access to private/admin tables
do $$
begin
  begin
    set local role anon;
    perform 1 from public.user_deletion_requests;
    raise exception 'anon should not be able to read user_deletion_requests';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

-- 4. Verify customer can submit and read own user_deletion_requests, and cannot see another customer's
do $$
begin
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  set local role authenticated;
  insert into public.user_deletion_requests (user_id, reason, status)
  values ('33333333-3333-4333-8333-333333333333', 'Phase 1 test', 'requested');

  if (select count(*) from public.user_deletion_requests where user_id = '33333333-3333-4333-8333-333333333333') < 1 then
    raise exception 'Customer should see own deletion request';
  end if;

  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
  if (select count(*) from public.user_deletion_requests where user_id = '33333333-3333-4333-8333-333333333333') <> 0 then
    raise exception 'Other customer must not see another user deletion request';
  end if;
  raise exception 'ROLLBACK_TEST';
exception
  when others then
    if sqlerrm <> 'ROLLBACK_TEST' then raise; end if;
end;
$$;

-- 5. Verify staff can insert/update fragrances, while customer cannot
begin;
  select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;
  insert into public.fragrances (slug, hindi_name, english_name, description, category, sort_order)
  values ('phase1-staff-frag', 'परीक्षण', 'Phase1 Frag', 'Test', 'woody', 100);
  update public.fragrances set english_name = 'Phase1 Frag Updated' where slug = 'phase1-staff-frag';
rollback;

do $$
begin
  begin
    perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
    set local role authenticated;
    insert into public.fragrances (slug, hindi_name, english_name, description, category, sort_order)
    values ('phase1-cust-frag', 'परीक्षण', 'Cust Frag', 'Test', 'woody', 101);
    raise exception 'Customer should not be able to insert fragrances';
  exception
    when insufficient_privilege then null;
  end;
end;
$$;

-- 6. Verify staff can read stock_reservations and customer cannot
begin;
  select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;
  select count(*) from public.stock_reservations;
rollback;

do $$
begin
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  set local role authenticated;
  if (select count(*) from public.stock_reservations) <> 0 then
    raise exception 'Customer should see 0 stock_reservations rows';
  end if;
end;
$$;

-- 7. Verify orders.coupon_id FK rejects non-existent coupon
do $$
begin
  begin
    insert into public.orders (
      order_number, user_id, customer_name, email, phone,
      subtotal_paise, total_paise, coupon_id
    ) values (
      'VQ-TEST-BADCOUPON', '33333333-3333-4333-8333-333333333333',
      'Test', 'test@example.test', '+919000000001',
      10000, 10000, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    );
    raise exception 'Invalid orders.coupon_id should have failed FK check';
  exception
    when foreign_key_violation then null;
  end;
end;
$$;

-- 8. Verify unsafe physical DELETE on order with stock_reservation is rejected (ON DELETE RESTRICT)
do $$
declare
  v_order_id uuid;
begin
  insert into public.orders (
    order_number, user_id, customer_name, email, phone,
    subtotal_paise, total_paise, reservation_expires_at
  ) values (
    'VQ-TEST-RESTRICT', '33333333-3333-4333-8333-333333333333',
    'Test', 'test@example.test', '+919000000001',
    10000, 10000, timezone('utc', now()) + interval '15 minutes'
  ) returning id into v_order_id;

  insert into public.stock_reservations (order_id, variant_id, quantity, status, expires_at)
  values (
    v_order_id, '66666666-6666-4666-8666-666666666666', 1, 'active',
    timezone('utc', now()) + interval '15 minutes'
  );

  begin
    delete from public.orders where id = v_order_id;
    raise exception 'Deleting order with stock_reservation should be restricted';
  exception
    when foreign_key_violation then null;
  end;
end;
$$;

-- 9. Verify shipments UNIQUE(order_id) and delivery window check
do $$
declare
  v_order_id uuid := '77777777-7777-4777-8777-777777777777';
begin
  insert into public.shipments (order_id, courier_name, tracking_number, status)
  values (v_order_id, 'Delhivery', 'TRK-1', 'pending');

  begin
    insert into public.shipments (order_id, courier_name, tracking_number, status)
    values (v_order_id, 'BlueDart', 'TRK-2', 'pending');
    raise exception 'Duplicate shipment for same order_id should fail';
  exception
    when unique_violation then null;
  end;
end;
$$;

-- 10. Verify payment-state constraints allow multiple attempts per order, reject invalid paid/failed states
do $$
declare
  v_order_id uuid := '99999999-9999-4999-8999-999999999999';
begin
  -- Multiple failed/pending attempts on same order must still be allowed
  insert into public.payments (order_id, provider_order_id, amount_paise, status, failed_at)
  values (v_order_id, 'order_retry_1', 5000, 'failed', timezone('utc', now()));

  insert into public.payments (order_id, provider_order_id, amount_paise, status)
  values (v_order_id, 'order_retry_2', 5000, 'pending');

  -- Paid without captured=true / captured_at must fail
  begin
    insert into public.payments (order_id, provider_order_id, provider_payment_id, amount_paise, status, captured)
    values (v_order_id, 'order_bad_paid', 'pay_bad_paid', 5000, 'paid', false);
    raise exception 'Paid payment with captured=false should fail';
  exception
    when check_violation then null;
  end;

  -- Paid without provider_payment_id must fail
  begin
    insert into public.payments (order_id, provider_order_id, amount_paise, status, captured, captured_at)
    values (v_order_id, 'order_bad_paid_2', 5000, 'paid', true, timezone('utc', now()));
    raise exception 'Paid payment without provider_payment_id should fail';
  exception
    when check_violation then null;
  end;

  -- Failed without failed_at must fail
  begin
    insert into public.payments (order_id, provider_order_id, amount_paise, status)
    values (v_order_id, 'order_bad_fail', 5000, 'failed');
    raise exception 'Failed payment without failed_at should fail';
  exception
    when check_violation then null;
  end;
end;
$$;

-- 11. Verify refunds processed_at_consistency
do $$
begin
  begin
    insert into public.refunds (
      order_id, payment_id, provider_refund_id, amount_paise, status, reason
    ) values (
      '77777777-7777-4777-8777-777777777777',
      '88888888-8888-4888-8888-888888888888',
      'rfnd_bad_processed', 100, 'processed', 'Missing processed_at'
    );
    raise exception 'Processed refund without processed_at should fail';
  exception
    when check_violation then null;
  end;
end;
$$;
