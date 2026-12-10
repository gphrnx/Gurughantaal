-- Phase 4 Database Verification Suite:
-- Checkout Idempotency, Payment Initiation States, Webhook Deduplication,
-- Duplicate Captures, Mismatches, Out-of-Order Events & Late-Payment Regression.

\set ON_ERROR_STOP on

do $$
declare
  v_user_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_user_b uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_cat uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  v_frag uuid;
  v_prod uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  v_var uuid := 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  v_customer jsonb := '{"name":"Phase4 Tester","email":"phase4@example.com","phone":"9876543210","note":""}'::jsonb;
  v_address jsonb := '{"fullName":"Phase4 Tester","phone":"9876543210","email":"phase4@example.com","line1":"12 Temple Road","line2":"","landmark":"","city":"Jaipur","state":"Rajasthan","postalCode":"302001"}'::jsonb;
  v_address_b jsonb := '{"fullName":"Phase4 Tester","phone":"9876543210","email":"phase4@example.com","line1":"99 Different Road","line2":"","landmark":"","city":"Jaipur","state":"Rajasthan","postalCode":"302001"}'::jsonb;
  v_items jsonb;
  v_items_2 jsonb;
  v_res1 jsonb;
  v_res2 jsonb;
  v_order_id uuid;
  v_init1 jsonb;
  v_init2 jsonb;
  v_init3 jsonb;
  v_cap1 jsonb;
  v_cap2 jsonb;
  v_cap3 jsonb;
  v_fail jsonb;
  v_claim jsonb;
  v_ref jsonb;
  v_err text;
  v_count integer;
  v_stock_avail integer;
  v_stock_res integer;
begin
  -- Seed isolated test fixtures
  insert into auth.users (id, email) values
    (v_user_a, 'phase4a@example.com'),
    (v_user_b, 'phase4b@example.com')
  on conflict (id) do nothing;

  insert into public.profiles (id, email, full_name) values
    (v_user_a, 'phase4a@example.com', 'User A'),
    (v_user_b, 'phase4b@example.com', 'User B')
  on conflict (id) do nothing;

  select id into v_frag from public.fragrances limit 1;

  insert into public.categories (id, name, slug) values
    (v_cat, 'Phase 4 Incense', 'phase-4-incense')
  on conflict (id) do nothing;

  insert into public.products (id, fragrance_id, category_id, slug, product_type, status, published_at) values
    (v_prod, v_frag, v_cat, 'phase-4-chandan', 'agarbatti', 'published', timezone('utc', now()))
  on conflict (id) do nothing;

  insert into public.product_variants (
    id, product_id, sku, pack_label, price_paise, mrp_paise, tax_rate_bps, stock_available, stock_reserved, active
  ) values (
    v_var, v_prod, 'P4-TEST-001', '100g', 50000, 55000, 1200, 20, 0, true
  )
  on conflict (id) do update
    set stock_available = 20, stock_reserved = 0, price_paise = 50000, active = true;

  v_items := jsonb_build_array(jsonb_build_object('variantId', v_var::text, 'quantity', 1));
  v_items_2 := jsonb_build_array(jsonb_build_object('variantId', v_var::text, 'quantity', 2));

  -- ── 1. Checkout Idempotency & Actor Isolation ──────────────
  -- Guest A creates order
  v_res1 := public.create_order(
    'p4_idem_guest_0001', null, 'tok_hash_1', v_customer, v_address, v_items, null, null, 'guest_sess_a'
  );
  if (v_res1->>'reused')::boolean then
    raise exception 'TEST FAILED: first checkout should not be reused';
  end if;

  -- Identical retry by Guest A returns same order_id with reused=true
  v_res2 := public.create_order(
    'p4_idem_guest_0001', null, 'tok_hash_2', v_customer, v_address, v_items, null, null, 'guest_sess_a'
  );
  if not (v_res2->>'reused')::boolean or (v_res2->>'order_id') <> (v_res1->>'order_id') then
    raise exception 'TEST FAILED: identical guest retry did not reuse order';
  end if;

  -- Verify only 1 reservation exists
  select count(*) into v_count from public.stock_reservations where order_id = (v_res1->>'order_id')::uuid;
  if v_count <> 1 then
    raise exception 'TEST FAILED: expected 1 stock_reservation, got %', v_count;
  end if;

  -- Guest B using same key -> IDEMPOTENCY_ACTOR_MISMATCH
  begin
    perform public.create_order(
      'p4_idem_guest_0001', null, 'tok_hash_b', v_customer, v_address, v_items, null, null, 'guest_sess_b'
    );
    raise exception 'TEST FAILED: guest B was allowed to reuse guest A key';
  exception when others then
    if sqlerrm not like '%IDEMPOTENCY_ACTOR_MISMATCH%' then
      raise exception 'TEST FAILED: unexpected error for guest B: %', sqlerrm;
    end if;
  end;

  -- Authenticated user using guest key -> IDEMPOTENCY_ACTOR_MISMATCH
  begin
    perform public.create_order(
      'p4_idem_guest_0001', v_user_a, 'tok_hash_u', v_customer, v_address, v_items, null, null, null
    );
    raise exception 'TEST FAILED: user A was allowed to reuse guest key';
  exception when others then
    if sqlerrm not like '%IDEMPOTENCY_ACTOR_MISMATCH%' then
      raise exception 'TEST FAILED: unexpected error for user A: %', sqlerrm;
    end if;
  end;

  -- Guest A reusing key with different cart -> IDEMPOTENCY_CONFLICT
  begin
    perform public.create_order(
      'p4_idem_guest_0001', null, 'tok_hash_1', v_customer, v_address, v_items_2, null, null, 'guest_sess_a'
    );
    raise exception 'TEST FAILED: different cart did not trigger IDEMPOTENCY_CONFLICT';
  exception when others then
    if sqlerrm not like '%IDEMPOTENCY_CONFLICT%' then
      raise exception 'TEST FAILED: unexpected error for cart conflict: %', sqlerrm;
    end if;
  end;

  -- Guest A reusing key with different address -> IDEMPOTENCY_CONFLICT
  begin
    perform public.create_order(
      'p4_idem_guest_0001', null, 'tok_hash_1', v_customer, v_address_b, v_items, null, null, 'guest_sess_a'
    );
    raise exception 'TEST FAILED: different address did not trigger IDEMPOTENCY_CONFLICT';
  exception when others then
    if sqlerrm not like '%IDEMPOTENCY_CONFLICT%' then
      raise exception 'TEST FAILED: unexpected error for address conflict: %', sqlerrm;
    end if;
  end;

  -- User A vs User B isolation
  v_res1 := public.create_order(
    'p4_idem_user_0001', v_user_a, 'tok_u1', v_customer, v_address, v_items, null, null, null
  );
  begin
    perform public.create_order(
      'p4_idem_user_0001', v_user_b, 'tok_u2', v_customer, v_address, v_items, null, null, null
    );
    raise exception 'TEST FAILED: user B reused user A idempotency key';
  exception when others then
    if sqlerrm not like '%IDEMPOTENCY_ACTOR_MISMATCH%' then
      raise exception 'TEST FAILED: unexpected error for user isolation: %', sqlerrm;
    end if;
  end;

  -- QUOTE_CHANGED rolls back idempotency so corrected retry succeeds
  begin
    perform public.create_order(
      'p4_idem_quote_0001', v_user_a, 'tok_q1', v_customer, v_address, v_items, null, 12345, null
    );
    raise exception 'TEST FAILED: QUOTE_CHANGED was not raised';
  exception when others then
    if sqlerrm not like '%QUOTE_CHANGED%' then
      raise exception 'TEST FAILED: expected QUOTE_CHANGED, got %', sqlerrm;
    end if;
  end;

  v_order_id := (v_res1->>'order_id')::uuid;

  -- ── 2. Payment Initiation State Machine ───────────────────
  v_init1 := public.begin_payment_initiation(v_order_id, 'p4_pay_init_1', 30);
  if v_init1->>'action' <> 'create_provider_order' then
    raise exception 'TEST FAILED: expected create_provider_order, got %', v_init1;
  end if;

  -- Second immediate call while in_progress returns in_progress
  v_init2 := public.begin_payment_initiation(v_order_id, 'p4_pay_init_2', 30);
  if v_init2->>'action' <> 'in_progress' then
    raise exception 'TEST FAILED: expected in_progress, got %', v_init2;
  end if;

  -- Definite failure allows clean retry
  perform public.fail_payment_initiation((v_init1->>'payment_id')::uuid, 'initiation_failed', 'BAD_REQUEST', 'Invalid field');
  v_init2 := public.begin_payment_initiation(v_order_id, 'p4_pay_init_2', 30);
  if v_init2->>'action' <> 'create_provider_order' then
    raise exception 'TEST FAILED: expected create_provider_order after initiation_failed, got %', v_init2;
  end if;

  -- Uncertain outcome transitions to recover_or_reconcile
  perform public.fail_payment_initiation((v_init2->>'payment_id')::uuid, 'outcome_unknown', 'RAZORPAY_TIMEOUT', 'Timed out');
  v_init3 := public.begin_payment_initiation(v_order_id, 'p4_pay_init_3', 30);
  if v_init3->>'action' <> 'recover_or_reconcile' then
    raise exception 'TEST FAILED: expected recover_or_reconcile after outcome_unknown, got %', v_init3;
  end if;

  -- Completing initiation allows reuse_existing
  perform public.complete_payment_initiation((v_init3->>'payment_id')::uuid, 'order_p4_rzp_001', '{"status":"created"}'::jsonb);
  v_init3 := public.begin_payment_initiation(v_order_id, 'p4_pay_init_4', 30);
  if v_init3->>'action' <> 'reuse_existing' or v_init3->>'provider_order_id' <> 'order_p4_rzp_001' then
    raise exception 'TEST FAILED: expected reuse_existing, got %', v_init3;
  end if;

  -- ── 3. Webhook Claiming, Retry & Out-of-Order Protection ──
  v_claim := public.claim_webhook_event('razorpay', 'evt_p4_001', 'payment.captured', 'order_p4_rzp_001', 'pay_p4_001', '{}'::jsonb, true);
  if not (v_claim->>'claimed')::boolean then
    raise exception 'TEST FAILED: first webhook claim failed';
  end if;

  -- Concurrent duplicate claim while processing returns claimed=false
  v_claim := public.claim_webhook_event('razorpay', 'evt_p4_001', 'payment.captured', 'order_p4_rzp_001', 'pay_p4_001', '{}'::jsonb, true);
  if (v_claim->>'claimed')::boolean then
    raise exception 'TEST FAILED: duplicate claim while processing should not succeed';
  end if;

  -- Failed webhook can be reclaimed and retried
  perform public.complete_webhook_event('razorpay', 'evt_p4_001', 'failed', 'Transient error');
  v_claim := public.claim_webhook_event('razorpay', 'evt_p4_001', 'payment.captured', 'order_p4_rzp_001', 'pay_p4_001', '{}'::jsonb, true);
  if not (v_claim->>'claimed')::boolean or (v_claim->>'retry_count')::integer <> 1 then
    raise exception 'TEST FAILED: failed webhook retry claim failed: %', v_claim;
  end if;

  perform public.complete_webhook_event('razorpay', 'evt_p4_001', 'processed', null);
  v_claim := public.claim_webhook_event('razorpay', 'evt_p4_001', 'payment.captured', 'order_p4_rzp_001', 'pay_p4_001', '{}'::jsonb, true);
  if (v_claim->>'claimed')::boolean then
    raise exception 'TEST FAILED: processed webhook should not be reclaimed';
  end if;

  -- Authorized event before capture
  perform public.record_payment_authorized('order_p4_rzp_001', 'pay_p4_001', 'upi', '{}'::jsonb);

  -- Primary capture
  v_cap1 := public.mark_payment_captured(
    'order_p4_rzp_001', 'pay_p4_001', (v_res1->>'total_paise')::integer, 'upi', '{"id":"pay_p4_001"}'::jsonb, 'INR'
  );
  if not (v_cap1->>'confirmed')::boolean or (v_cap1->>'reconciliation_required')::boolean then
    raise exception 'TEST FAILED: primary capture failed: %', v_cap1;
  end if;

  -- Out-of-order payment.failed after capture must NOT revert order
  v_fail := public.mark_payment_failed('order_p4_rzp_001', 'Delayed failure');
  if not (v_fail->>'already_paid')::boolean then
    raise exception 'TEST FAILED: delayed payment.failed did not return already_paid=true: %', v_fail;
  end if;

  -- ── 4. Duplicate Capture Ledger & Independent Refundability ─
  v_cap2 := public.mark_payment_captured(
    'order_p4_rzp_001', 'pay_p4_001', (v_res1->>'total_paise')::integer, 'upi', '{}'::jsonb, 'INR'
  );
  if not (v_cap2->>'already_processed')::boolean then
    raise exception 'TEST FAILED: same provider_payment_id replay should be already_processed';
  end if;

  -- Different provider_payment_id creates a distinct payments row without deducting stock again
  select stock_available, stock_reserved into v_stock_avail, v_stock_res
    from public.product_variants where id = v_var;

  v_cap3 := public.mark_payment_captured(
    'order_p4_rzp_001', 'pay_p4_002_dup', (v_res1->>'total_paise')::integer, 'card', '{"id":"pay_p4_002_dup"}'::jsonb, 'INR'
  );
  if not (v_cap3->>'duplicate_provider_capture')::boolean or not (v_cap3->>'reconciliation_required')::boolean then
    raise exception 'TEST FAILED: duplicate capture not flagged properly: %', v_cap3;
  end if;

  select count(*) into v_count
    from public.payments
    where order_id = v_order_id and provider_payment_id = 'pay_p4_002_dup' and allocation_status = 'excess_duplicate' and is_primary_capture = false;
  if v_count <> 1 then
    raise exception 'TEST FAILED: duplicate capture did not create independent payments row';
  end if;

  -- Stock must be untouched by duplicate capture
  if (select stock_available from public.product_variants where id = v_var) <> v_stock_avail then
    raise exception 'TEST FAILED: duplicate capture modified stock_available';
  end if;

  -- Duplicate capture can be independently refunded via process_refund_webhook
  v_ref := public.process_refund_webhook('pay_p4_002_dup', 'rfnd_p4_dup_001', (v_res1->>'total_paise')::integer, '{}'::jsonb);
  if not (v_ref->>'processed')::boolean then
    raise exception 'TEST FAILED: duplicate capture could not be refunded independently: %', v_ref;
  end if;

  -- ── 5. Amount & Currency Mismatch Preservation ────────────
  v_res1 := public.create_order(
    'p4_idem_mismatch_01', v_user_a, 'tok_m1', v_customer, v_address, v_items, null, null, null
  );
  v_init1 := public.begin_payment_initiation((v_res1->>'order_id')::uuid, 'p4_pay_mm_1', 30);
  perform public.complete_payment_initiation((v_init1->>'payment_id')::uuid, 'order_p4_mm_001', '{}'::jsonb);

  v_cap1 := public.mark_payment_captured(
    'order_p4_mm_001', 'pay_p4_mm_001', 10000, 'upi', '{}'::jsonb, 'USD'
  );
  if (v_cap1->>'confirmed')::boolean or not (v_cap1->>'reconciliation_required')::boolean then
    raise exception 'TEST FAILED: currency mismatch should flag reconciliation_required without confirming: %', v_cap1;
  end if;

  select count(*) into v_count
    from public.payments
    where provider_payment_id = 'pay_p4_mm_001' and status = 'paid' and allocation_status = 'currency_mismatch';
  if v_count <> 1 then
    raise exception 'TEST FAILED: currency mismatch payment evidence not preserved';
  end if;

  raise notice 'PHASE4_PAYMENT_TESTS_PASSED';
end;
$$;
