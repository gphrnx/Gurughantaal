// Phase 3 Concurrency & Late-Payment Coupon Reacquisition Test Suite
// Runs genuinely overlapping independent PostgreSQL connections against
// `vasudhaiva-pg` (`PG_DB` env var, defaults to `vasudhaiva_phase3_fresh`).

import { spawn } from "node:child_process";

const CONTAINER = process.env.PG_CONTAINER || "vasudhaiva-pg";
const DB = process.env.PG_DB || "vasudhaiva_phase3_fresh";
const PGUSER = process.env.PG_USER || "postgres";
const RUN_TAG = Date.now().toString(36);

function runPsql(sql, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      ["exec", "-i", CONTAINER, "psql", "-U", PGUSER, "-d", DB, "-v", "ON_ERROR_STOP=1", "-Atq"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`psql timed out after ${timeoutMs}ms\n${stderr}`));
    }, timeoutMs);

    child.stdout.on("data", (d) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });

    child.stdin.write(`SET statement_timeout = '5s';\nSET lock_timeout = '4s';\n${sql}\n`);
    child.stdin.end();
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function setupFixture(suffix, stock = 20) {
  const uniq = `${suffix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const slug = `p3-conc-${uniq}`;
  const sku = `P3-CONC-${uniq.toUpperCase()}`;
  const sql = `
    insert into auth.users (id, email, raw_user_meta_data) values
      ('22222222-2222-4222-8222-222222222222', 'staff@example.test', '{"full_name":"Staff"}')
    on conflict (id) do nothing;
    insert into public.user_roles (user_id, role) values
      ('22222222-2222-4222-8222-222222222222', 'staff')
    on conflict (user_id, role) do nothing;

    do $$
    declare
      v_frag uuid;
      v_prod uuid;
      v_var uuid;
    begin
      select id into v_frag from public.fragrances limit 1;
      perform set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
      set local role authenticated;
      v_prod := public.admin_create_product_with_variant(
        v_frag, null, '${slug}', 'P3 Conc ${suffix}', 'agarbatti',
        '${sku}', '100g', 50000, 40000, 1200
      );
      select id into v_var from public.product_variants where product_id = v_prod;
      perform public.admin_adjust_stock(v_var, ${stock}, 'restock', 'P3 concurrency test');
      reset role;
      update public.products set status = 'published', published_at = timezone('utc', now()) where id = v_prod;
      update public.product_variants set active = true where id = v_var;
    end $$;
    select id from public.product_variants where sku = '${sku}';
  `;
  const res = await runPsql(sql);
  assert(res.code === 0, `setupFixture failed: ${res.stderr}`);
  return res.stdout.split("\n").pop().trim();
}

function orderSql(idem, email, variantId, couponCode, expectedTotal = "null") {
  return `
    select public.create_order(
      '${idem}',
      null,
      'hash_${idem}',
      jsonb_build_object('name', 'Test User', 'email', '${email}', 'phone', '+919876543210'),
      jsonb_build_object('fullName', 'Test User', 'phone', '+919876543210', 'email', '${email}',
                         'line1', '123 Temple Rd', 'city', 'Varanasi', 'state', 'Uttar Pradesh', 'postalCode', '221001'),
      jsonb_build_array(jsonb_build_object('variantId', '${variantId}', 'quantity', 1)),
      '${couponCode}',
      ${expectedTotal}
    );
  `;
}

// 1. Concurrent last-use global coupon limit (usage_limit = 1)
async function testConcurrentGlobalCouponLimit() {
  const varId = await setupFixture("global");
  const code = `P3GLB_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const cRes = await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 1, 1, true);
  `);
  assert(cRes.code === 0, `insert coupon failed: ${cRes.stderr}`);

  const [r1, r2] = await Promise.all([
    runPsql(orderSql(`p3_glb_1_${Date.now()}`, "u1@example.test", varId, code)),
    runPsql(orderSql(`p3_glb_2_${Date.now()}`, "u2@example.test", varId, code)),
  ]);

  const successes = [r1, r2].filter((r) => r.code === 0);
  const failures = [r1, r2].filter((r) => r.code !== 0);
  assert(successes.length === 1, `Expected 1 success, got ${successes.length}`);
  assert(failures.length === 1, `Expected 1 failure, got ${failures.length}`);
  assert(failures[0].stderr.includes("COUPON_EXHAUSTED"), `Expected COUPON_EXHAUSTED, got ${failures[0].stderr}`);

  const check = await runPsql(`select usage_count from public.coupons where code = '${code}';`);
  assert(check.stdout === "1", `Expected usage_count=1, got ${check.stdout}`);
  console.log("PASS [1/7]: Concurrent global coupon limit serialized (1 won, 1 COUPON_EXHAUSTED)");
}

// 2. Concurrent per-customer coupon limit (per_customer_limit = 1, same email)
async function testConcurrentPerCustomerCouponLimit() {
  const varId = await setupFixture("percust");
  const code = `P3CUS_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const cRes = await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 10, 1, true);
  `);
  assert(cRes.code === 0, `insert coupon failed: ${cRes.stderr}`);

  const [r1, r2] = await Promise.all([
    runPsql(orderSql(`p3_cus_1_${Date.now()}`, "same@example.test", varId, code)),
    runPsql(orderSql(`p3_cus_2_${Date.now()}`, "same@example.test", varId, code)),
  ]);

  const successes = [r1, r2].filter((r) => r.code === 0);
  const failures = [r1, r2].filter((r) => r.code !== 0);
  assert(successes.length === 1, `Expected 1 success, got ${successes.length}`);
  assert(failures.length === 1, `Expected 1 failure, got ${failures.length}`);
  assert(
    failures[0].stderr.includes("COUPON_PER_CUSTOMER_LIMIT"),
    `Expected COUPON_PER_CUSTOMER_LIMIT, got ${failures[0].stderr}`,
  );

  const check = await runPsql(`select usage_count from public.coupons where code = '${code}';`);
  assert(check.stdout === "1", `Expected usage_count=1, got ${check.stdout}`);
  console.log("PASS [2/7]: Concurrent per-customer coupon limit serialized (1 won, 1 rejected)");
}

// 3. Concurrent mark_payment_captured vs release_expired_reservations with coupon
async function testConcurrentCaptureVsExpireWithCoupon() {
  const varId = await setupFixture("capexp");
  const code = `P3CE_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 5, 1, true);
  `);

  const idem = `p3_ce_${Date.now()}`;
  const oRes = await runPsql(orderSql(idem, "ce@example.test", varId, code));
  assert(oRes.code === 0, `create_order failed: ${oRes.stderr}`);
  const order = JSON.parse(oRes.stdout);

  const provOrder = `order_p3_ce_${Date.now()}`;
  await runPsql(`
    insert into public.payments (order_id, provider, provider_order_id, amount_paise, currency, status, idempotency_key)
    values ('${order.order_id}', 'razorpay', '${provOrder}', ${order.total_paise}, 'INR', 'pending', '${idem}:pay');
    update public.orders set reservation_expires_at = timezone('utc', now()) - interval '1 minute' where id = '${order.order_id}';
    update public.stock_reservations set expires_at = timezone('utc', now()) - interval '1 minute' where order_id = '${order.order_id}';
  `);

  const [capRes, expRes] = await Promise.all([
    runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_p3_ce_${RUN_TAG}', ${order.total_paise}, 'upi', '{}'::jsonb);`),
    runPsql(`select public.release_expired_reservations();`),
  ]);

  assert(capRes.code === 0 && expRes.code === 0, `Concurrent capture/expire errored: ${capRes.stderr} | ${expRes.stderr}`);

  const verify = await runPsql(`
    select o.payment_status, o.fulfilment_status, cr.status, c.usage_count
    from public.orders o
    join public.coupon_redemptions cr on cr.order_id = o.id
    join public.coupons c on c.id = cr.coupon_id
    where o.id = '${order.order_id}';
  `);
  assert(verify.stdout === "paid|confirmed|applied|1", `Expected paid|confirmed|applied|1, got ${verify.stdout}`);
  console.log("PASS [3/7]: Concurrent capture vs expiry with coupon preserved applied|1");
}

// 4. Duplicate capture & duplicate release do not double-count coupon usage
async function testDuplicateCaptureAndReleaseIdempotency() {
  const varId = await setupFixture("dup");
  const code = `P3DUP_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 5, 1, true);
  `);

  const idem = `p3_dup_${Date.now()}`;
  const oRes = await runPsql(orderSql(idem, "dup@example.test", varId, code));
  const order = JSON.parse(oRes.stdout);
  const provOrder = `order_p3_dup_${Date.now()}`;
  await runPsql(`
    insert into public.payments (order_id, provider, provider_order_id, amount_paise, currency, status, idempotency_key)
    values ('${order.order_id}', 'razorpay', '${provOrder}', ${order.total_paise}, 'INR', 'pending', '${idem}:pay');
  `);

  const [c1, c2] = await Promise.all([
    runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_dup_${RUN_TAG}', ${order.total_paise}, 'upi', '{}'::jsonb);`),
    runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_dup_${RUN_TAG}', ${order.total_paise}, 'upi', '{}'::jsonb);`),
  ]);
  assert(c1.code === 0 && c2.code === 0, `Duplicate capture failed: ${c1.stderr} | ${c2.stderr}`);

  const check = await runPsql(`select usage_count from public.coupons where code = '${code}';`);
  assert(check.stdout === "1", `Expected usage_count=1 after duplicate capture, got ${check.stdout}`);

  // Also test duplicate release on another unpaid order
  const o2Res = await runPsql(orderSql(`p3_dup2_${Date.now()}`, "dup2@example.test", varId, code));
  const o2 = JSON.parse(o2Res.stdout);
  const [rel1, rel2] = await Promise.all([
    runPsql(`select public.cancel_unpaid_order('${o2.order_id}', 'Test 1');`),
    runPsql(`select public.cancel_unpaid_order('${o2.order_id}', 'Test 2');`),
  ]);
  assert(rel1.code === 0 && rel2.code === 0, `Duplicate cancel failed`);
  const check2 = await runPsql(`select usage_count from public.coupons where code = '${code}';`);
  assert(check2.stdout === "1", `Expected usage_count=1 after duplicate release, got ${check2.stdout}`);
  console.log("PASS [4/7]: Duplicate capture & duplicate release keep usage_count exact");
}

// 5. Late payment after coupon release when capacity remains available
async function testLatePaymentCouponReacquired() {
  const varId = await setupFixture("lateok");
  const code = `P3LOK_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 2, 1, true);
  `);

  const idem = `p3_lok_${Date.now()}`;
  const oRes = await runPsql(orderSql(idem, "lok@example.test", varId, code));
  const order = JSON.parse(oRes.stdout);
  const provOrder = `order_p3_lok_${Date.now()}`;
  await runPsql(`
    insert into public.payments (order_id, provider, provider_order_id, amount_paise, currency, status, idempotency_key)
    values ('${order.order_id}', 'razorpay', '${provOrder}', ${order.total_paise}, 'INR', 'pending', '${idem}:pay');
    update public.orders set reservation_expires_at = timezone('utc', now()) - interval '1 minute' where id = '${order.order_id}';
    update public.stock_reservations set expires_at = timezone('utc', now()) - interval '1 minute' where order_id = '${order.order_id}';
    select public.release_expired_reservations();
  `);

  const cap = await runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_lok_${RUN_TAG}', ${order.total_paise}, 'upi', '{}'::jsonb);`);
  assert(cap.code === 0, `Late capture failed: ${cap.stderr}`);
  const result = JSON.parse(cap.stdout);
  assert(result.confirmed === true && result.reconciliation_required === false, `Expected confirmed=true, got ${cap.stdout}`);

  const check = await runPsql(`
    select c.usage_count, cr.status
    from public.coupons c
    join public.coupon_redemptions cr on cr.coupon_id = c.id
    where cr.order_id = '${order.order_id}';
  `);
  assert(check.stdout === "1|applied", `Expected 1|applied, got ${check.stdout}`);
  console.log("PASS [5/7]: Late payment reacquired available coupon cleanly");
}

// 6. Late payment after coupon capacity exhausted by another customer
async function testLatePaymentCouponExhausted() {
  const varId = await setupFixture("lateexh");
  const code = `P3LEX_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 1, 1, true);
  `);

  const idem1 = `p3_lex1_${Date.now()}`;
  const o1Res = await runPsql(orderSql(idem1, "lex1@example.test", varId, code));
  const o1 = JSON.parse(o1Res.stdout);
  const provOrder = `order_p3_lex_${Date.now()}`;
  await runPsql(`
    insert into public.payments (order_id, provider, provider_order_id, amount_paise, currency, status, idempotency_key)
    values ('${o1.order_id}', 'razorpay', '${provOrder}', ${o1.total_paise}, 'INR', 'pending', '${idem1}:pay');
    update public.orders set reservation_expires_at = timezone('utc', now()) - interval '1 minute' where id = '${o1.order_id}';
    update public.stock_reservations set expires_at = timezone('utc', now()) - interval '1 minute' where order_id = '${o1.order_id}';
    select public.release_expired_reservations();
  `);

  // Another customer takes the 1 available coupon slot
  const o2Res = await runPsql(orderSql(`p3_lex2_${Date.now()}`, "lex2@example.test", varId, code));
  assert(o2Res.code === 0, `Second order failed: ${o2Res.stderr}`);

  // Now late payment arrives for Order 1
  const cap = await runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_lex_${RUN_TAG}', ${o1.total_paise}, 'upi', '{}'::jsonb);`);
  assert(cap.code === 0, `Late capture failed: ${cap.stderr}`);
  const result = JSON.parse(cap.stdout);
  assert(
    result.confirmed === false && result.reconciliation_required === true && result.reason === "COUPON_EXHAUSTED",
    `Expected reconciliation_required with COUPON_EXHAUSTED, got ${cap.stdout}`,
  );

  const check = await runPsql(`
    select o.payment_status, o.total_paise, o.reconciliation_required, c.usage_count, cr.status
    from public.orders o
    join public.coupon_redemptions cr on cr.order_id = o.id
    join public.coupons c on c.id = cr.coupon_id
    where o.id = '${o1.order_id}';
  `);
  assert(
    check.stdout === `paid|${o1.total_paise}|t|1|released`,
    `Expected paid|${o1.total_paise}|t|1|released, got ${check.stdout}`,
  );
  console.log("PASS [6/7]: Late payment with exhausted coupon preserved payment & flagged reconciliation");
}

// 7. Late payment after coupon disabled or expired
async function testLatePaymentCouponDisabledOrExpired() {
  const varId = await setupFixture("latedis");
  const code = `P3LDS_${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await runPsql(`
    insert into public.coupons (code, discount_type, discount_value, usage_limit, per_customer_limit, active)
    values ('${code}', 'fixed', 5000, 5, 1, true);
  `);

  const idem = `p3_lds_${Date.now()}`;
  const oRes = await runPsql(orderSql(idem, "lds@example.test", varId, code));
  const order = JSON.parse(oRes.stdout);
  const provOrder = `order_p3_lds_${Date.now()}`;
  await runPsql(`
    insert into public.payments (order_id, provider, provider_order_id, amount_paise, currency, status, idempotency_key)
    values ('${order.order_id}', 'razorpay', '${provOrder}', ${order.total_paise}, 'INR', 'pending', '${idem}:pay');
    update public.orders set reservation_expires_at = timezone('utc', now()) - interval '1 minute' where id = '${order.order_id}';
    update public.stock_reservations set expires_at = timezone('utc', now()) - interval '1 minute' where order_id = '${order.order_id}';
    select public.release_expired_reservations();
    update public.coupons set active = false where code = '${code}';
  `);

  const cap = await runPsql(`select public.mark_payment_captured('${provOrder}', 'pay_lds_${RUN_TAG}', ${order.total_paise}, 'upi', '{}'::jsonb);`);
  assert(cap.code === 0, `Late capture failed: ${cap.stderr}`);
  const result = JSON.parse(cap.stdout);
  assert(
    result.confirmed === false && result.reconciliation_required === true && result.reason === "COUPON_DISABLED",
    `Expected COUPON_DISABLED reconciliation, got ${cap.stdout}`,
  );
  console.log("PASS [7/7]: Late payment with disabled coupon flagged reconciliation");
}

async function main() {
  await testConcurrentGlobalCouponLimit();
  await testConcurrentPerCustomerCouponLimit();
  await testConcurrentCaptureVsExpireWithCoupon();
  await testDuplicateCaptureAndReleaseIdempotency();
  await testLatePaymentCouponReacquired();
  await testLatePaymentCouponExhausted();
  await testLatePaymentCouponDisabledOrExpired();
  console.log("ALL_PHASE3_CONCURRENCY_TESTS_PASSED");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
