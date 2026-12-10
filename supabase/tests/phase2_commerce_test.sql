-- Phase 2 database regression tests (Groups 1, 3, 4)
-- Covers inventory invariants, late payment capture & expiration scenarios A-F,
-- and atomic product, image, and default address RPCs.

\set ON_ERROR_STOP on

-- Ensure test users exist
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

-- ─────────────────────────────────────────────────────────────
-- Test Group 1: Inventory invariants (admin_adjust_stock)
-- ─────────────────────────────────────────────────────────────
do $$
declare
  v_frag_id uuid;
  v_prod_id uuid;
  v_var_id uuid;
  v_res jsonb;
  v_before integer;
  v_after integer;
  v_mov_count integer;
begin
  select id into v_frag_id from public.fragrances limit 1;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;

  v_prod_id := public.admin_create_product_with_variant(
    v_frag_id, null, 'p2-inv-test-prod', 'Phase 2 inventory test', 'agarbatti',
    'P2-INV-001', '100g', 25000, 20000, 1200
  );
  select id into v_var_id from public.product_variants where product_id = v_prod_id;

  -- Valid increase: 0 -> 10
  v_res := public.admin_adjust_stock(v_var_id, 10, 'restock', 'Initial stock');
  if (v_res->>'stock_before')::integer <> 0 or (v_res->>'stock_after')::integer <> 10 then
    raise exception 'Expected 0->10, got %', v_res;
  end if;

  -- Valid decrease: 10 -> 7
  v_res := public.admin_adjust_stock(v_var_id, -3, 'damage', 'Damaged');
  if (v_res->>'stock_before')::integer <> 10 or (v_res->>'stock_after')::integer <> 7 then
    raise exception 'Expected 10->7, got %', v_res;
  end if;

  -- Verify movement records
  select count(*) into v_mov_count from public.inventory_movements where variant_id = v_var_id;
  if v_mov_count <> 2 then
    raise exception 'Expected 2 movements, got %', v_mov_count;
  end if;

  -- Invalid negative stock: 7 - 8 = -1
  begin
    perform public.admin_adjust_stock(v_var_id, -8, 'adjustment', 'Too low');
    raise exception 'Should have rejected negative stock';
  exception when others then
    if sqlerrm not like '%NEGATIVE_STOCK%' then raise; end if;
  end;

  -- Invalid variant ID
  begin
    perform public.admin_adjust_stock('00000000-0000-4000-8000-000000000000', 5, 'restock', 'Missing');
    raise exception 'Should have rejected missing variant';
  exception when others then
    if sqlerrm not like '%VARIANT_NOT_FOUND%' then raise; end if;
  end;

  -- Conflict with reserved stock: set stock_reserved = 5, try -3 (7-3=4 < 5)
  reset role;
  update public.product_variants set stock_reserved = 5 where id = v_var_id;
  set local role authenticated;

  begin
    perform public.admin_adjust_stock(v_var_id, -3, 'adjustment', 'Below reserved');
    raise exception 'Should have rejected adjustment below reserved';
  exception when others then
    if sqlerrm not like '%STOCK_BELOW_RESERVED%' then raise; end if;
  end;

  -- Unauthorized customer attempt
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  begin
    perform public.admin_adjust_stock(v_var_id, 5, 'restock', 'Unauthorized');
    raise exception 'Customer should not adjust stock';
  exception when others then
    if sqlerrm not like '%FORBIDDEN%' then raise; end if;
  end;

  raise exception 'ROLLBACK_TEST';
exception when others then
  if sqlerrm <> 'ROLLBACK_TEST' then raise; end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Test Group 3: Payment capture & expiration (Scenarios A–F)
-- ─────────────────────────────────────────────────────────────
do $$
declare
  v_frag_id uuid;
  v_prod_id uuid;
  v_var_id uuid;
  v_order jsonb;
  v_order_id uuid;
  v_cap jsonb;
  v_ord_row public.orders%rowtype;
  v_pay_row public.payments%rowtype;
  v_var_row public.product_variants%rowtype;
  v_res_row public.stock_reservations%rowtype;
  v_mov_cnt integer;
  v_coupon_id uuid;
  v_red_row public.coupon_redemptions%rowtype;
  v_rel_cnt integer;
begin
  select id into v_frag_id from public.fragrances limit 1;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;
  v_prod_id := public.admin_create_product_with_variant(
    v_frag_id, null, 'p2-cap-test-prod', 'Phase 2 capture test', 'agarbatti',
    'P2-CAP-001', '100g', 25000, 20000, 1200
  );
  select id into v_var_id from public.product_variants where product_id = v_prod_id;
  perform public.admin_adjust_stock(v_var_id, 10, 'restock', 'Seed 10');

  reset role;
  update public.products set status = 'published', published_at = now() where id = v_prod_id;
  update public.product_variants set active = true where id = v_var_id;

  insert into public.coupons (code, discount_type, discount_value, active)
  values ('P2TEST10', 'fixed', 1000, true)
  returning id into v_coupon_id;

  -- Scenario A: Active reservation + Scenario E (duplicate) + Scenario F (second capture)
  v_order := public.create_order(
    'p2_idem_scen_a_0001',
    '33333333-3333-4333-8333-333333333333',
    null,
    '{"name":"Cust A","email":"custa@example.test","phone":"+919876543210"}'::jsonb,
    '{"fullName":"Cust A","phone":"+919876543210","email":"custa@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 2)),
    'P2TEST10'
  );
  v_order_id := (v_order->>'order_id')::uuid;
  insert into public.payments (order_id, provider_order_id, amount_paise, status)
  values (v_order_id, 'rzp_ord_scen_a', (v_order->>'total_paise')::integer, 'pending');

  v_cap := public.mark_payment_captured('rzp_ord_scen_a', 'rzp_pay_scen_a_1', (v_order->>'total_paise')::integer, 'upi');
  if (v_cap->>'confirmed')::boolean is not true or (v_cap->>'reconciliation_required')::boolean is not false then
    raise exception 'Scenario A failed: %', v_cap;
  end if;

  -- Scenario E: Duplicate capture same payment ID
  v_cap := public.mark_payment_captured('rzp_ord_scen_a', 'rzp_pay_scen_a_1', (v_order->>'total_paise')::integer, 'upi');
  if (v_cap->>'already_processed')::boolean is not true then
    raise exception 'Scenario E failed: %', v_cap;
  end if;

  -- Scenario F: Unexpected second provider capture
  v_cap := public.mark_payment_captured('rzp_ord_scen_a', 'rzp_pay_scen_a_2', (v_order->>'total_paise')::integer, 'card');
  if (v_cap->>'duplicate_provider_capture')::boolean is not true or (v_cap->>'reconciliation_required')::boolean is not true then
    raise exception 'Scenario F failed: %', v_cap;
  end if;

  select * into v_var_row from public.product_variants where id = v_var_id;
  select count(*) into v_mov_cnt from public.inventory_movements where reference_id = v_order_id;
  if v_var_row.stock_available <> 8 or v_var_row.stock_reserved <> 0 or v_mov_cnt <> 1 then
    raise exception 'Scenario A/E/F stock mismatch: avail=%, res=%, mov=%', v_var_row.stock_available, v_var_row.stock_reserved, v_mov_cnt;
  end if;

  -- Scenario B: Expired reservation with sufficient inventory (and coupon re-applied)
  v_order := public.create_order(
    'p2_idem_scen_b_0001',
    '33333333-3333-4333-8333-333333333333',
    null,
    '{"name":"Cust B","email":"custb@example.test","phone":"+919876543210"}'::jsonb,
    '{"fullName":"Cust B","phone":"+919876543210","email":"custb@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 3)),
    'P2TEST10'
  );
  v_order_id := (v_order->>'order_id')::uuid;
  insert into public.payments (order_id, provider_order_id, amount_paise, status)
  values (v_order_id, 'rzp_ord_scen_b', (v_order->>'total_paise')::integer, 'pending');

  -- Force expiration and run release_expired_reservations twice (test idempotency)
  update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id = v_order_id;
  v_rel_cnt := public.release_expired_reservations();
  if v_rel_cnt < 1 then raise exception 'Expected >= 1 expired reservation released'; end if;
  v_rel_cnt := public.release_expired_reservations();
  if v_rel_cnt <> 0 then raise exception 'Repeated release should return 0, got %', v_rel_cnt; end if;

  -- Capture late payment for Scenario B (8 available >= 3)
  v_cap := public.mark_payment_captured('rzp_ord_scen_b', 'rzp_pay_scen_b_1', (v_order->>'total_paise')::integer, 'upi');
  if (v_cap->>'confirmed')::boolean is not true or (v_cap->>'late_capture_reallocated')::boolean is not true then
    raise exception 'Scenario B failed: %', v_cap;
  end if;
  select * into v_var_row from public.product_variants where id = v_var_id;
  select * into v_red_row from public.coupon_redemptions where order_id = v_order_id;
  if v_var_row.stock_available <> 5 or v_var_row.stock_reserved <> 0 or v_red_row.status <> 'applied' then
    raise exception 'Scenario B state mismatch: avail=%, res=%, coupon=%', v_var_row.stock_available, v_var_row.stock_reserved, v_red_row.status;
  end if;

  -- Scenario C: Expired reservation with insufficient inventory
  v_order := public.create_order(
    'p2_idem_scen_c_0001',
    '33333333-3333-4333-8333-333333333333',
    null,
    '{"name":"Cust C","email":"custc@example.test","phone":"+919876543210"}'::jsonb,
    '{"fullName":"Cust C","phone":"+919876543210","email":"custc@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 5)),
    null
  );
  v_order_id := (v_order->>'order_id')::uuid;
  insert into public.payments (order_id, provider_order_id, amount_paise, status)
  values (v_order_id, 'rzp_ord_scen_c', (v_order->>'total_paise')::integer, 'pending');

  update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id = v_order_id;
  perform public.release_expired_reservations();

  -- Another customer buys 2 units, leaving only 3 available (need 5)
  update public.product_variants set stock_available = 3 where id = v_var_id;

  v_cap := public.mark_payment_captured('rzp_ord_scen_c', 'rzp_pay_scen_c_1', (v_order->>'total_paise')::integer, 'upi');
  if (v_cap->>'confirmed')::boolean is not false or (v_cap->>'reconciliation_required')::boolean is not true then
    raise exception 'Scenario C failed: %', v_cap;
  end if;
  select * into v_ord_row from public.orders where id = v_order_id;
  select * into v_pay_row from public.payments where order_id = v_order_id;
  select * into v_var_row from public.product_variants where id = v_var_id;
  if v_ord_row.payment_status <> 'paid' or v_ord_row.fulfilment_status = 'confirmed' or v_ord_row.reconciliation_required is not true
     or v_pay_row.status <> 'paid' or v_var_row.stock_available <> 3 then
    raise exception 'Scenario C state mismatch';
  end if;

  -- Scenario D: Explicitly cancelled order
  v_order := public.create_order(
    'p2_idem_scen_d_0001',
    '33333333-3333-4333-8333-333333333333',
    null,
    '{"name":"Cust D","email":"custd@example.test","phone":"+919876543210"}'::jsonb,
    '{"fullName":"Cust D","phone":"+919876543210","email":"custd@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 1)),
    null
  );
  v_order_id := (v_order->>'order_id')::uuid;
  insert into public.payments (order_id, provider_order_id, amount_paise, status)
  values (v_order_id, 'rzp_ord_scen_d', (v_order->>'total_paise')::integer, 'pending');

  perform public.cancel_unpaid_order(v_order_id, 'Customer cancelled');
  v_cap := public.mark_payment_captured('rzp_ord_scen_d', 'rzp_pay_scen_d_1', (v_order->>'total_paise')::integer, 'upi');
  if (v_cap->>'confirmed')::boolean is not false or (v_cap->>'reconciliation_required')::boolean is not true
     or (v_cap->>'reason') <> 'ORDER_EXPLICITLY_CANCELLED' then
    raise exception 'Scenario D failed: %', v_cap;
  end if;
  select * into v_ord_row from public.orders where id = v_order_id;
  if v_ord_row.fulfilment_status <> 'cancelled' or v_ord_row.payment_status <> 'paid' then
    raise exception 'Scenario D state mismatch';
  end if;

  raise exception 'ROLLBACK_TEST';
exception when others then
  if sqlerrm <> 'ROLLBACK_TEST' then raise; end if;
end;
$$;

-- ─────────────────────────────────────────────────────────────
-- Test Group 4: Other atomic operations (product, image, address)
-- ─────────────────────────────────────────────────────────────
do $$
declare
  v_frag_id uuid;
  v_prod_id uuid;
  v_img1 uuid;
  v_img2 uuid;
  v_pos1 integer;
  v_pos2 integer;
  v_addr1 uuid;
  v_addr2 uuid;
  v_def_count integer;
begin
  select id into v_frag_id from public.fragrances limit 1;

  -- Product creation rollback on duplicate/invalid variant
  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;
  begin
    perform public.admin_create_product_with_variant(
      v_frag_id, null, 'p2-rollback-prod', 'Desc', 'agarbatti',
      'P2-ROLLBACK-SKU', 'Pack', 10000, 15000, 1200 -- price > mrp fails
    );
    raise exception 'Should have failed price > mrp';
  exception when others then
    if sqlerrm not like '%INVALID_VARIANT_PRICING%' then raise; end if;
  end;
  if exists (select 1 from public.products where slug = 'p2-rollback-prod') then
    raise exception 'Product should not exist after rollback';
  end if;

  -- Product image swap
  v_prod_id := public.admin_create_product_with_variant(
    v_frag_id, null, 'p2-img-prod', 'Desc', 'agarbatti',
    'P2-IMG-SKU', 'Pack', 15000, 10000, 1200
  );
  insert into public.product_images (product_id, url, position) values (v_prod_id, 'https://example.test/1.jpg', 0) returning id into v_img1;
  insert into public.product_images (product_id, url, position) values (v_prod_id, 'https://example.test/2.jpg', 1) returning id into v_img2;

  perform public.admin_swap_product_image_positions(v_prod_id, v_img1, 1);
  select position into v_pos1 from public.product_images where id = v_img1;
  select position into v_pos2 from public.product_images where id = v_img2;
  if v_pos1 <> 1 or v_pos2 <> 0 then
    raise exception 'Image swap failed: pos1=%, pos2=%', v_pos1, v_pos2;
  end if;

  -- Non-negative position check
  begin
    update public.product_images set position = -1 where id = v_img1;
    raise exception 'Negative image position should be rejected';
  exception when check_violation then null;
  end;

  -- Default address selection & cross-customer isolation
  perform set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
  insert into public.addresses (user_id, recipient_name, phone, line1, city, state, postal_code, is_default)
  values ('33333333-3333-4333-8333-333333333333', 'U1', '+919876543210', 'Line 1', 'Mumbai', 'MH', '400001', true)
  returning id into v_addr1;
  insert into public.addresses (user_id, recipient_name, phone, line1, city, state, postal_code, is_default)
  values ('33333333-3333-4333-8333-333333333333', 'U1', '+919876543210', 'Line 2', 'Pune', 'MH', '411001', false)
  returning id into v_addr2;

  perform public.set_default_address(v_addr2);
  select count(*) into v_def_count from public.addresses
    where user_id = '33333333-3333-4333-8333-333333333333' and is_default = true;
  if v_def_count <> 1 then
    raise exception 'Expected 1 default address, got %', v_def_count;
  end if;

  -- Other customer cannot modify user1's address
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
  begin
    perform public.set_default_address(v_addr1);
    raise exception 'Other customer should not set default on someone else address';
  exception when others then
    if sqlerrm not like '%ADDRESS_NOT_FOUND%' then raise; end if;
  end;

  raise exception 'ROLLBACK_TEST';
exception when others then
  if sqlerrm <> 'ROLLBACK_TEST' then raise; end if;
end;
$$;

select 'PHASE2_COMMERCE_TESTS_PASSED' as status;
