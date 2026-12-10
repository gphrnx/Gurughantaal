-- Phase 3 Financial Regression Tests (Groups 1, 2, 4, 5, 6)
-- Covers authoritative pricing, overflow guards, quote-vs-order consistency,
-- coupon scoping & allocation, post-discount GST-inclusive tax, shipping, and
-- historical snapshot immutability.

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

do $$
declare
  v_frag_id uuid;
  v_cat_a uuid;
  v_cat_b uuid;
  v_prod_a uuid;
  v_prod_b uuid;
  v_prod_zero uuid;
  v_var_a uuid;
  v_var_b uuid;
  v_var_zero uuid;
  v_var_big uuid;
  v_quote jsonb;
  v_order jsonb;
  v_order_row public.orders%rowtype;
  v_item_disc_sum integer;
  v_item_tax_sum integer;
  v_coupon_id uuid;
begin
  select id into v_frag_id from public.fragrances limit 1;

  -- Create two categories
  insert into public.categories (name, slug) values ('P3 Cat A', 'p3-cat-a') returning id into v_cat_a;
  insert into public.categories (name, slug) values ('P3 Cat B', 'p3-cat-b') returning id into v_cat_b;

  perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
  set local role authenticated;

  -- Product A: ₹1,000.00 (100000 paise), 18% GST (1800 bps), Category A
  v_prod_a := public.admin_create_product_with_variant(
    v_frag_id, v_cat_a, 'p3-prod-a', 'Phase 3 Prod A', 'agarbatti',
    'P3-SKU-A', '100g', 120000, 100000, 1800
  );
  select id into v_var_a from public.product_variants where product_id = v_prod_a;
  perform public.admin_adjust_stock(v_var_a, 50, 'restock', 'P3 test');

  -- Product B: ₹500.00 (50000 paise), 12% GST (1200 bps), Category B
  v_prod_b := public.admin_create_product_with_variant(
    v_frag_id, v_cat_b, 'p3-prod-b', 'Phase 3 Prod B', 'dhupbatti',
    'P3-SKU-B', '50g', 60000, 50000, 1200
  );
  select id into v_var_b from public.product_variants where product_id = v_prod_b;
  perform public.admin_adjust_stock(v_var_b, 50, 'restock', 'P3 test');

  -- Product Zero: ₹118.00 (11800 paise), 0% GST (0 bps)
  v_prod_zero := public.admin_create_product_with_variant(
    v_frag_id, null, 'p3-prod-zero', 'Phase 3 Zero Tax', 'agarbatti',
    'P3-SKU-Z', '10g', 11800, 11800, 0
  );
  select id into v_var_zero from public.product_variants where product_id = v_prod_zero;
  perform public.admin_adjust_stock(v_var_zero, 50, 'restock', 'P3 test');

  -- High-price variant for overflow test: ₹1,000,000.00 (100,000,000 paise)
  v_prod_a := public.admin_create_product_with_variant(
    v_frag_id, null, 'p3-prod-big', 'Phase 3 Big', 'agarbatti',
    'P3-SKU-BIG', '10kg', 100000000, 100000000, 0
  );
  select id into v_var_big from public.product_variants where product_id = v_prod_a;
  perform public.admin_adjust_stock(v_var_big, 50, 'restock', 'P3 test');

  reset role;

  update public.products set status = 'published', published_at = timezone('utc', now())
    where slug in ('p3-prod-a', 'p3-prod-b', 'p3-prod-zero', 'p3-prod-big');
  update public.product_variants set active = true
    where id in (v_var_a, v_var_b, v_var_zero, v_var_big);

  -- Configure deterministic shipping: ₹75 flat (7500 paise), free at ₹999 (99900 paise)
  update public.store_settings
    set flat_shipping_paise = 7500,
        free_shipping_threshold_paise = 99900,
        tax_config = jsonb_set(coalesce(tax_config, '{}'::jsonb), '{prices_include_tax}', 'true'::jsonb, true)
    where id = true;

  -- Group 4: Unsupported tax-exclusive setting must be rejected by DB constraint
  begin
    update public.store_settings
      set tax_config = jsonb_build_object('prices_include_tax', false)
      where id = true;
    raise exception 'Should have rejected prices_include_tax = false';
  exception when check_violation then
    null;
  end;

  -- Group 1: Integer overflow guard (100,000,000 * 30 = 3,000,000,000 > max_int)
  begin
    perform public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_big, 'quantity', 30)), null, null);
    raise exception 'Should have rejected integer overflow';
  exception when others then
    if sqlerrm not like '%AMOUNT_OVERFLOW%' then raise; end if;
  end;

  -- Group 1: Invalid quantities (0 and 100)
  begin
    perform public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 0)), null, null);
    raise exception 'Should have rejected qty 0';
  exception when others then
    if sqlerrm not like '%INVALID_QUANTITY%' then raise; end if;
  end;

  begin
    perform public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 100)), null, null);
    raise exception 'Should have rejected qty 100';
  exception when others then
    if sqlerrm not like '%INVALID_QUANTITY%' then raise; end if;
  end;

  -- Group 4: Tax-inclusive extraction exactness (₹118 at 18% -> ₹18 tax; ₹118 at 0% -> ₹0 tax)
  update public.product_variants set price_paise = 11800, mrp_paise = 11800 where id = v_var_a;
  v_quote := public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 1)), null, null);
  if (v_quote->>'tax_paise')::integer <> 1800 then
    raise exception 'Expected 1800 tax paise for 11800 at 18%%, got %', v_quote->>'tax_paise';
  end if;
  -- Below free shipping threshold (11800 < 99900) => shipping 7500
  if (v_quote->>'shipping_paise')::integer <> 7500 then
    raise exception 'Expected 7500 shipping below threshold, got %', v_quote->>'shipping_paise';
  end if;

  -- Restore Variant A to ₹1,000.00 (100000 paise)
  update public.product_variants set price_paise = 100000, mrp_paise = 120000 where id = v_var_a;

  -- Group 5: Shipping threshold boundary (99900 free vs 99800 charged)
  update public.product_variants set price_paise = 99900 where id = v_var_a;
  v_quote := public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 1)), null, null);
  if (v_quote->>'shipping_paise')::integer <> 0 then
    raise exception 'Expected 0 shipping at threshold 99900, got %', v_quote->>'shipping_paise';
  end if;

  update public.product_variants set price_paise = 99800 where id = v_var_a;
  v_quote := public.quote_cart(jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 1)), null, null);
  if (v_quote->>'shipping_paise')::integer <> 7500 then
    raise exception 'Expected 7500 shipping at 99800, got %', v_quote->>'shipping_paise';
  end if;

  -- Restore Variant A to ₹1,000.00 (100000 paise)
  update public.product_variants set price_paise = 100000 where id = v_var_a;

  -- Group 2: Product-scoped coupon (10% off Product A only)
  insert into public.coupons (
    code, discount_type, discount_value, minimum_order_paise, applies_to_product_ids, active
  ) values (
    'P3PRODA10', 'percentage', 1000, 0, array[(select product_id from public.product_variants where id = v_var_a)], true
  );

  -- Cart with Product A (₹1,000) + Product B (₹500) => discount must be ₹100 (10000), NOT ₹150 (15000)
  v_quote := public.quote_cart(
    jsonb_build_array(
      jsonb_build_object('variantId', v_var_a, 'quantity', 1),
      jsonb_build_object('variantId', v_var_b, 'quantity', 1)
    ),
    'P3PRODA10',
    'customer@example.test'
  );
  if (v_quote->>'subtotal_paise')::integer <> 150000 then
    raise exception 'Expected subtotal 150000, got %', v_quote->>'subtotal_paise';
  end if;
  if (v_quote->>'discount_paise')::integer <> 10000 then
    raise exception 'Expected scoped discount 10000, got %', v_quote->>'discount_paise';
  end if;

  -- Post-discount tax:
  -- Line A: (100000 - 10000) = 90000 at 18% => round(90000 * 1800 / 11800) = 13729
  -- Line B: 50000 at 12% => round(50000 * 1200 / 11200) = 5357
  -- Total tax = 13729 + 5357 = 19086
  if (v_quote->>'tax_paise')::integer <> 19086 then
    raise exception 'Expected post-discount tax 19086, got %', v_quote->>'tax_paise';
  end if;

  -- Group 2: Scoped coupon on ineligible-only cart must raise COUPON_NOT_APPLICABLE
  begin
    perform public.quote_cart(
      jsonb_build_array(jsonb_build_object('variantId', v_var_b, 'quantity', 1)),
      'P3PRODA10',
      'customer@example.test'
    );
    raise exception 'Should have rejected ineligible cart';
  exception when others then
    if sqlerrm not like '%COUPON_NOT_APPLICABLE%' then raise; end if;
  end;

  -- Group 2: Category-scoped fixed coupon exceeding eligible subtotal is capped at eligible subtotal
  insert into public.coupons (
    code, discount_type, discount_value, minimum_order_paise, applies_to_category_ids, active
  ) values (
    'P3CATB999', 'fixed', 99900, 0, array[v_cat_b], true
  );
  v_quote := public.quote_cart(
    jsonb_build_array(
      jsonb_build_object('variantId', v_var_a, 'quantity', 1),
      jsonb_build_object('variantId', v_var_b, 'quantity', 1)
    ),
    'P3CATB999',
    'customer@example.test'
  );
  if (v_quote->>'discount_paise')::integer <> 50000 then
    raise exception 'Expected fixed scoped discount capped at 50000, got %', v_quote->>'discount_paise';
  end if;

  -- Group 5: Discount pushes net below free shipping threshold (100000 - 10000 = 90000 < 99900 => shipping 7500)
  v_quote := public.quote_cart(
    jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 1)),
    'P3PRODA10',
    'customer@example.test'
  );
  if (v_quote->>'shipping_paise')::integer <> 7500 then
    raise exception 'Expected shipping 7500 after discount reduced net to 90000, got %', v_quote->>'shipping_paise';
  end if;

  -- Group 6: QUOTE_CHANGED detection when expected_total_paise mismatches
  begin
    perform public.create_order(
      'p3_idem_mismatch_001',
      '33333333-3333-4333-8333-333333333333',
      null,
      jsonb_build_object('name', 'Customer', 'email', 'customer@example.test', 'phone', '+919876543210'),
      jsonb_build_object('fullName', 'Customer', 'phone', '+919876543210', 'email', 'customer@example.test',
                         'line1', '123 Temple Road', 'city', 'Varanasi', 'state', 'Uttar Pradesh', 'postalCode', '221001'),
      jsonb_build_array(jsonb_build_object('variantId', v_var_a, 'quantity', 1)),
      'P3PRODA10',
      999999
    );
    raise exception 'Should have rejected stale quote total';
  exception when others then
    if sqlerrm not like '%QUOTE_CHANGED%' then raise; end if;
  end;

  -- Group 6: Exact quote-to-order consistency + item-level allocation reconciliation
  v_quote := public.quote_cart(
    jsonb_build_array(
      jsonb_build_object('variantId', v_var_a, 'quantity', 1),
      jsonb_build_object('variantId', v_var_b, 'quantity', 1),
      jsonb_build_object('variantId', v_var_zero, 'quantity', 1)
    ),
    'P3PRODA10',
    'customer@example.test'
  );

  v_order := public.create_order(
    'p3_idem_exact_0001',
    '33333333-3333-4333-8333-333333333333',
    null,
    jsonb_build_object('name', 'Customer', 'email', 'customer@example.test', 'phone', '+919876543210'),
    jsonb_build_object('fullName', 'Customer', 'phone', '+919876543210', 'email', 'customer@example.test',
                       'line1', '123 Temple Road', 'city', 'Varanasi', 'state', 'Uttar Pradesh', 'postalCode', '221001'),
    jsonb_build_array(
      jsonb_build_object('variantId', v_var_a, 'quantity', 1),
      jsonb_build_object('variantId', v_var_b, 'quantity', 1),
      jsonb_build_object('variantId', v_var_zero, 'quantity', 1)
    ),
    'P3PRODA10',
    (v_quote->>'total_paise')::integer
  );

  if (v_order->>'subtotal_paise')::integer <> (v_quote->>'subtotal_paise')::integer
     or (v_order->>'discount_paise')::integer <> (v_quote->>'discount_paise')::integer
     or (v_order->>'tax_paise')::integer <> (v_quote->>'tax_paise')::integer
     or (v_order->>'shipping_paise')::integer <> (v_quote->>'shipping_paise')::integer
     or (v_order->>'total_paise')::integer <> (v_quote->>'total_paise')::integer then
    raise exception 'Order totals (%) diverged from quote (%)', v_order, v_quote;
  end if;

  select sum(discount_paise)::integer, sum(tax_paise)::integer
    into v_item_disc_sum, v_item_tax_sum
  from public.order_items
  where order_id = (v_order->>'order_id')::uuid;

  if v_item_disc_sum <> (v_order->>'discount_paise')::integer then
    raise exception 'Item discount sum % <> order discount %', v_item_disc_sum, v_order->>'discount_paise';
  end if;
  if v_item_tax_sum <> (v_order->>'tax_paise')::integer then
    raise exception 'Item tax sum % <> order tax %', v_item_tax_sum, v_order->>'tax_paise';
  end if;

  -- Historical snapshot immutability: mutating variant price & shipping settings does not alter created order
  update public.product_variants set price_paise = 200000, mrp_paise = 200000 where id = v_var_a;
  update public.store_settings set flat_shipping_paise = 50000 where id = true;

  select * into v_order_row from public.orders where id = (v_order->>'order_id')::uuid;
  if v_order_row.total_paise <> (v_quote->>'total_paise')::integer then
    raise exception 'Historical order total mutated!';
  end if;

  raise exception 'ROLLBACK_TEST';
exception when others then
  if sqlerrm <> 'ROLLBACK_TEST' then
    raise;
  end if;
end;
$$;

select 'PHASE3_FINANCIAL_TESTS_PASSED' as result;
