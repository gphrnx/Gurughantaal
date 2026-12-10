-- Phase 5 SQL Test Suite: Refund Reservation, Order Transitions, Fulfilment, Shipments & Invoices

do $$
declare
  v_admin_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05';
  v_user_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05';
  v_cat_id uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccc05';
  v_frag_id uuid := 'ffffffff-ffff-4fff-8fff-ffffffffff05';
  v_prod_id uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddd05';
  v_var_id uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05';
  v_order_res jsonb;
  v_order_id uuid;
  v_payment_id uuid;
  v_dup_payment_id uuid;
  v_init1 jsonb;
  v_init2 jsonb;
  v_fin jsonb;
  v_wh jsonb;
  v_ship jsonb;
  v_inv1 jsonb;
  v_inv2 jsonb;
  v_total integer;
  v_order_status public.payment_status;
  v_rec_req boolean;
  v_stock_before integer;
  v_stock_after integer;
begin
  -- Seed users, roles, category, product, variant
  insert into auth.users (id, email) values
    (v_admin_id, 'p5admin@example.test'),
    (v_user_id, 'p5user@example.test')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, email) values
    (v_admin_id, 'P5 Admin', 'p5admin@example.test'),
    (v_user_id, 'P5 User', 'p5user@example.test')
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role) values
    (v_admin_id, 'admin')
  on conflict do nothing;

  insert into public.fragrances (id, slug, hindi_name, english_name, category) values
    (v_frag_id, 'p5-frag', 'पी5 सुगंध', 'P5 Fragrance', 'spiritual')
  on conflict (id) do nothing;

  insert into public.categories (id, slug, name, active) values
    (v_cat_id, 'p5-cat', 'P5 Category', true)
  on conflict (id) do nothing;

  insert into public.products (id, fragrance_id, category_id, slug, product_type, status, published_at) values
    (v_prod_id, v_frag_id, v_cat_id, 'p5-prod', 'agarbatti', 'published', timezone('utc', now()))
  on conflict (id) do nothing;

  insert into public.product_variants (id, product_id, sku, pack_label, price_paise, mrp_paise, tax_rate_bps, stock_available, stock_reserved, active) values
    (v_var_id, v_prod_id, 'P5-SKU-1', '12ml', 100000, 110000, 1800, 10, 0, true)
  on conflict (id) do nothing;

  -- Create order & capture payment
  v_order_res := public.create_order(
    'p5_user_key_1',
    v_user_id,
    null,
    jsonb_build_object('name', 'P5 User', 'email', 'p5user@example.test', 'phone', '9876543210'),
    jsonb_build_object('fullName', 'P5 User', 'phone', '9876543210', 'email', 'p5user@example.test', 'line1', '123 Road', 'city', 'Varanasi', 'state', 'Uttar Pradesh', 'postalCode', '221001'),
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 1)),
    null,
    null
  );
  v_order_id := (v_order_res->>'order_id')::uuid;
  v_total := (v_order_res->>'total_paise')::integer;

  insert into public.payments (order_id, provider, provider_order_id, amount_paise, status, initiation_status)
  values (v_order_id, 'razorpay', 'order_p5_001', v_total, 'pending', 'provider_order_created')
  returning id into v_payment_id;

  -- Unpaid order cannot issue invoice or advance fulfilment
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  begin
    perform public.issue_order_invoice(v_order_id);
    raise exception 'TEST FAILED: unpaid invoice should fail';
  exception when others then
    if sqlerrm not like '%ORDER_NOT_PAID%' then raise; end if;
  end;

  begin
    perform public.admin_update_fulfilment(v_order_id, 'confirmed', 'premature');
    raise exception 'TEST FAILED: unpaid fulfilment should fail';
  exception when others then
    if sqlerrm not like '%ORDER_NOT_PAID%' then raise; end if;
  end;

  -- Capture primary payment
  perform public.mark_payment_captured('order_p5_001', 'pay_p5_001', v_total, 'upi', '{}'::jsonb, 'INR');

  -- Capture excess duplicate payment
  perform public.mark_payment_captured('order_p5_001', 'pay_p5_001_dup', v_total, 'card', '{}'::jsonb, 'INR');
  select id into v_dup_payment_id from public.payments where provider_payment_id = 'pay_p5_001_dup';

  -- Non-admin cannot initiate refund
  perform set_config('request.jwt.claim.sub', v_user_id::text, true);
  begin
    perform public.admin_initiate_refund(v_order_id, v_payment_id, 10000, 'Unauthorized', 'k_unauth');
    raise exception 'TEST FAILED: non-admin refund should fail';
  exception when others then
    if sqlerrm not like '%FORBIDDEN%' then raise; end if;
  end;

  -- Admin initiates partial refund on primary payment (even while DUPLICATE_PROVIDER_CAPTURE flag is set)
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  v_init1 := public.admin_initiate_refund(v_order_id, v_payment_id, 20000, 'Partial 1', 'k_p5_1');
  if (v_init1->>'operation_state') <> 'initiation_in_progress' then
    raise exception 'TEST FAILED: expected initiation_in_progress';
  end if;

  -- Provider timeout -> outcome_unknown keeps capacity reserved!
  v_fin := public.admin_finalize_refund((v_init1->>'refund_id')::uuid, 'outcome_unknown', null, null, '{}'::jsonb, 'RAZORPAY_TIMEOUT', 'timed out');
  if (v_fin->>'committed_total_paise')::integer <> 20000 then
    raise exception 'TEST FAILED: outcome_unknown must keep capacity reserved';
  end if;

  -- Excessive refund exceeding remaining (v_total - 20000) must fail
  begin
    perform public.admin_initiate_refund(v_order_id, v_payment_id, v_total - 10000, 'Too much', 'k_p5_excess');
    raise exception 'TEST FAILED: excessive refund should fail';
  exception when others then
    if sqlerrm not like '%REFUND_EXCEEDS_PAYMENT%' then raise; end if;
  end;

  -- Definite provider failure releases capacity
  v_init2 := public.admin_initiate_refund(v_order_id, v_payment_id, 15000, 'Will fail', 'k_p5_2');
  v_fin := public.admin_finalize_refund((v_init2->>'refund_id')::uuid, 'failed', null, 'failed', '{}'::jsonb, 'BAD_REQUEST', 'rejected');
  if (v_fin->>'committed_total_paise')::integer <> 20000 then
    raise exception 'TEST FAILED: failed refund should release capacity back to 20000';
  end if;

  -- Recover first refund as processed
  v_fin := public.admin_finalize_refund((v_init1->>'refund_id')::uuid, 'processed', 'rfnd_p5_001', 'processed', '{}'::jsonb);
  if (v_fin->>'payment_status') <> 'partially_refunded' then
    raise exception 'TEST FAILED: expected partially_refunded, got %', v_fin->>'payment_status';
  end if;

  -- Refund excess duplicate capture fully -> primary order payment_status must stay partially_refunded, and DUPLICATE_PROVIDER_CAPTURE clears!
  v_init2 := public.admin_initiate_refund(v_order_id, v_dup_payment_id, v_total, 'Refund duplicate capture', 'k_p5_dup');
  v_fin := public.admin_finalize_refund((v_init2->>'refund_id')::uuid, 'processed', 'rfnd_p5_dup', 'processed', '{}'::jsonb);
  select payment_status, reconciliation_required into v_order_status, v_rec_req from public.orders where id = v_order_id;
  if v_order_status <> 'partially_refunded' then
    raise exception 'TEST FAILED: refunding duplicate capture altered primary order payment_status to %', v_order_status;
  end if;
  if v_rec_req then
    raise exception 'TEST FAILED: DUPLICATE_PROVIDER_CAPTURE flag should clear once all excess captures are refunded';
  end if;

  -- Duplicate refund webhook is harmless
  v_wh := public.process_refund_webhook('pay_p5_001', 'rfnd_p5_001', 20000, '{}'::jsonb, 'processed');
  if not (v_wh->>'already_processed')::boolean then
    raise exception 'TEST FAILED: duplicate webhook should be already_processed';
  end if;

  -- Fulfilment + shipment + invoice
  perform public.admin_update_fulfilment(v_order_id, 'shipped', 'Dispatched');
  v_ship := public.admin_upsert_shipment(v_order_id, 'BlueDart', 'BD12345', 'https://bluedart.example/BD12345', 'in_transit');
  if (v_ship->>'courier_name') <> 'BlueDart' then
    raise exception 'TEST FAILED: shipment upsert failed';
  end if;

  -- Invalid reverse transition from delivered -> packed must fail
  perform public.admin_update_fulfilment(v_order_id, 'delivered', 'Delivered');
  begin
    perform public.admin_update_fulfilment(v_order_id, 'packed', 'Invalid reverse');
    raise exception 'TEST FAILED: delivered -> packed should fail';
  exception when others then
    if sqlerrm not like '%INVALID_FULFILMENT_TRANSITION%' then raise; end if;
  end;

  -- Invoice issuance is idempotent
  v_inv1 := public.issue_order_invoice(v_order_id);
  v_inv2 := public.issue_order_invoice(v_order_id);
  if (v_inv1->>'invoice_number') <> (v_inv2->>'invoice_number') or not (v_inv2->>'already_issued')::boolean then
    raise exception 'TEST FAILED: invoice issuance not idempotent';
  end if;

  -- Unpaid cancellation restores inventory exactly once
  select stock_available - stock_reserved into v_stock_before from public.product_variants where id = v_var_id;
  v_order_res := public.create_order(
    'p5_user_key_cancel',
    v_user_id,
    null,
    jsonb_build_object('name', 'P5 User', 'email', 'p5user@example.test', 'phone', '9876543210'),
    jsonb_build_object('fullName', 'P5 User', 'phone', '9876543210', 'email', 'p5user@example.test', 'line1', '123 Road', 'city', 'Varanasi', 'state', 'Uttar Pradesh', 'postalCode', '221001'),
    jsonb_build_array(jsonb_build_object('variantId', v_var_id, 'quantity', 2)),
    null,
    null
  );
  perform public.admin_cancel_order((v_order_res->>'order_id')::uuid, 'Cancel 1');
  perform public.admin_cancel_order((v_order_res->>'order_id')::uuid, 'Cancel 2');
  select stock_available - stock_reserved into v_stock_after from public.product_variants where id = v_var_id;
  if v_stock_after <> v_stock_before then
    raise exception 'TEST FAILED: duplicate cancel altered stock (% vs %)', v_stock_before, v_stock_after;
  end if;

  raise notice 'PHASE5_SQL_TESTS_PASSED';
end;
$$;
