// Phase 4 Genuine Concurrency Test Suite
// Runs genuinely overlapping independent PostgreSQL connections against
// `vasudhaiva-pg` (`PG_DB` env var, defaults to `vasudhaiva_phase4_fresh`).

import { spawn } from "node:child_process";

const CONTAINER = process.env.PG_CONTAINER || "vasudhaiva-pg";
const DB = process.env.PG_DB || "vasudhaiva_phase4_fresh";
const PGUSER = process.env.PG_USER || "postgres";
const TAG = Date.now().toString(36);

function runPsql(sql, timeoutMs = 15000) {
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

    child.stdin.write(sql);
    child.stdin.end();
  });
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04";
const CAT_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccc04";
const PROD_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddd04";
const VAR_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04";

const CUSTOMER = JSON.stringify({
  name: "Phase4 Conc",
  email: `p4conc_${TAG}@example.com`,
  phone: "9876543210",
  note: "",
});
const ADDRESS = JSON.stringify({
  fullName: "Phase4 Conc",
  phone: "9876543210",
  email: `p4conc_${TAG}@example.com`,
  line1: "12 Temple Road",
  line2: "",
  landmark: "",
  city: "Jaipur",
  state: "Rajasthan",
  postalCode: "302001",
});
const ITEMS = JSON.stringify([{ variantId: VAR_ID, quantity: 1 }]);

async function setupFixtures() {
  const res = await runPsql(`
    insert into auth.users (id, email) values ('${USER_ID}', 'p4conc_${TAG}@example.com') on conflict (id) do nothing;
    insert into public.profiles (id, email, full_name) values ('${USER_ID}', 'p4conc_${TAG}@example.com', 'P4 Conc') on conflict (id) do nothing;
    insert into public.categories (id, name, slug) values ('${CAT_ID}', 'P4 Conc Cat', 'p4-conc-cat') on conflict (id) do nothing;
    insert into public.products (id, fragrance_id, category_id, slug, product_type, status, published_at)
      values ('${PROD_ID}', (select id from public.fragrances limit 1), '${CAT_ID}', 'p4-conc-product', 'agarbatti', 'published', timezone('utc', now()))
      on conflict (id) do nothing;
    insert into public.product_variants (id, product_id, sku, pack_label, price_paise, mrp_paise, tax_rate_bps, stock_available, stock_reserved, active)
      values ('${VAR_ID}', '${PROD_ID}', 'P4-CONC-001', '100g', 50000, 55000, 1200, 50, 0, true)
      on conflict (id) do update set stock_available = 50, stock_reserved = 0, active = true;
  `);
  assert(res.code === 0, `setupFixtures failed: ${res.stderr}`);
}

async function testConcurrentCheckoutIdempotency() {
  const key = `p4_conc_idem_${TAG}_1`;
  const sql = `
    select (public.create_order(
      '${key}', '${USER_ID}', 'tok_c1', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
    ))::text;
  `;
  const [r1, r2] = await Promise.all([runPsql(sql), runPsql(sql)]);
  assert(r1.code === 0 && r2.code === 0, `concurrent create_order failed: ${r1.stderr} | ${r2.stderr}`);
  const j1 = JSON.parse(r1.stdout);
  const j2 = JSON.parse(r2.stdout);
  assert(j1.order_id === j2.order_id, "concurrent retries created different order_ids");
  assert(
    (j1.reused === false && j2.reused === true) || (j1.reused === true && j2.reused === false),
    `expected exactly one reused=false and one reused=true, got ${r1.stdout} & ${r2.stdout}`,
  );
  console.log("  PASS [1/8]: Concurrent duplicate checkout serialized to 1 order");
}

async function testConcurrentPaymentInitiation() {
  const key = `p4_conc_init_${TAG}_2`;
  const oRes = await runPsql(`
    select (public.create_order(
      '${key}', '${USER_ID}', 'tok_c2', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
    )->>'order_id');
  `);
  assert(oRes.code === 0, oRes.stderr);
  const orderId = oRes.stdout.trim();

  const [i1, i2] = await Promise.all([
    runPsql(`select public.begin_payment_initiation('${orderId}', 'p4_pay_c2_a_${TAG}', 30)::text;`),
    runPsql(`select public.begin_payment_initiation('${orderId}', 'p4_pay_c2_b_${TAG}', 30)::text;`),
  ]);
  assert(i1.code === 0 && i2.code === 0, `initiation race failed: ${i1.stderr} | ${i2.stderr}`);
  const a1 = JSON.parse(i1.stdout).action;
  const a2 = JSON.parse(i2.stdout).action;
  assert(
    (a1 === "create_provider_order" && a2 === "in_progress") ||
      (a2 === "create_provider_order" && a1 === "in_progress"),
    `expected create_provider_order + in_progress, got ${a1} & ${a2}`,
  );
  console.log("  PASS [2/8]: Concurrent payment initiation serialized (1 creates, 1 waits)");
}

async function testConcurrentSamePaymentCapture() {
  const key = `p4_conc_cap_${TAG}_3`;
  const oRes = await runPsql(`
    with o as (
      select public.create_order(
        '${key}', '${USER_ID}', 'tok_c3', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
      ) as d
    ),
    i as (
      select public.begin_payment_initiation((d->>'order_id')::uuid, 'p4_pay_c3_${TAG}', 30) as init, d from o
    ),
    c as (
      select public.complete_payment_initiation((init->>'payment_id')::uuid, 'order_rzp_c3_${TAG}', '{}'::jsonb), d from i
    )
    select (d->>'total_paise') from c;
  `);
  assert(oRes.code === 0, oRes.stderr);
  const totalPaise = Number(oRes.stdout.trim());

  const capSql = `
    select public.mark_payment_captured('order_rzp_c3_${TAG}', 'pay_rzp_c3_${TAG}', ${totalPaise}, 'upi', '{}'::jsonb, 'INR')::text;
  `;
  const [c1, c2] = await Promise.all([runPsql(capSql), runPsql(capSql)]);
  assert(c1.code === 0 && c2.code === 0, `concurrent capture failed: ${c1.stderr} | ${c2.stderr}`);
  const j1 = JSON.parse(c1.stdout);
  const j2 = JSON.parse(c2.stdout);
  assert(
    (j1.already_processed === false && j2.already_processed === true) ||
      (j2.already_processed === false && j1.already_processed === true),
    `expected 1 fresh capture + 1 idempotent replay, got ${c1.stdout} & ${c2.stdout}`,
  );
  console.log("  PASS [3/8]: Concurrent identical capture serialized cleanly");
}

async function testWebhookAndVerificationRace() {
  const evtId = `evt_p4_race_${TAG}`;
  const claimSql = `
    select public.claim_webhook_event('razorpay', '${evtId}', 'payment.captured', 'order_x', 'pay_x', '{}'::jsonb, true)::text;
  `;
  const [w1, w2] = await Promise.all([runPsql(claimSql), runPsql(claimSql)]);
  assert(w1.code === 0 && w2.code === 0, `webhook claim race failed: ${w1.stderr} | ${w2.stderr}`);
  const c1 = JSON.parse(w1.stdout).claimed;
  const c2 = JSON.parse(w2.stdout).claimed;
  assert((c1 && !c2) || (c2 && !c1), `expected exactly one claimed=true, got ${c1} & ${c2}`);
  console.log("  PASS [4/8]: Concurrent webhook delivery claimed by exactly 1 worker");
}

async function testCaptureVsExpiryRace() {
  const key = `p4_conc_exp_${TAG}_5`;
  const setup = await runPsql(`
    with o as (
      select public.create_order(
        '${key}', '${USER_ID}', 'tok_c5', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
      ) as d
    ),
    i as (
      select public.begin_payment_initiation((d->>'order_id')::uuid, 'p4_pay_c5_${TAG}', 30) as init, d from o
    ),
    c as (
      select public.complete_payment_initiation((init->>'payment_id')::uuid, 'order_rzp_c5_${TAG}', '{}'::jsonb), d from i
    )
    select (d->>'order_id') || '|' || (d->>'total_paise') from c;
  `);
  assert(setup.code === 0, setup.stderr);
  const [orderId, totalStr] = setup.stdout.trim().split("|");
  const totalPaise = Number(totalStr);

  const expSetup = await runPsql(`
    update public.stock_reservations
      set expires_at = timezone('utc', now()) - interval '1 minute'
      where order_id = '${orderId}';
  `);
  assert(expSetup.code === 0, expSetup.stderr);

  const [cap, exp] = await Promise.all([
    runPsql(`select public.mark_payment_captured('order_rzp_c5_${TAG}', 'pay_rzp_c5_${TAG}', ${totalPaise}, 'upi', '{}'::jsonb, 'INR')::text;`),
    runPsql(`select public.release_expired_reservations()::text;`),
  ]);
  assert(cap.code === 0 && exp.code === 0, `capture vs expiry race failed: ${cap.stderr} | ${exp.stderr}`);
  const jCap = JSON.parse(cap.stdout);
  assert(jCap.confirmed === true, `expected confirmed=true even in race, got ${cap.stdout}`);
  console.log("  PASS [5/8]: Capture vs reservation expiry race serialized without deadlocks");
}

async function testCaptureVsCancellationRace() {
  const key = `p4_conc_can_${TAG}_6`;
  const setup = await runPsql(`
    with o as (
      select public.create_order(
        '${key}', '${USER_ID}', 'tok_c6', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
      ) as d
    ),
    i as (
      select public.begin_payment_initiation((d->>'order_id')::uuid, 'p4_pay_c6_${TAG}', 30) as init, d from o
    ),
    c as (
      select public.complete_payment_initiation((init->>'payment_id')::uuid, 'order_rzp_c6_${TAG}', '{}'::jsonb), d from i
    )
    select (d->>'order_id') || '|' || (d->>'total_paise') from c;
  `);
  assert(setup.code === 0, setup.stderr);
  const [orderId, totalStr] = setup.stdout.trim().split("|");
  const totalPaise = Number(totalStr);

  const [cap, can] = await Promise.all([
    runPsql(`select public.mark_payment_captured('order_rzp_c6_${TAG}', 'pay_rzp_c6_${TAG}', ${totalPaise}, 'upi', '{}'::jsonb, 'INR')::text;`),
    runPsql(`select public.cancel_unpaid_order('${orderId}', 'Concurrent cancel')::text;`),
  ]);
  assert(cap.code === 0 && can.code === 0, `capture vs cancel race failed: ${cap.stderr} | ${can.stderr}`);
  const jCap = JSON.parse(cap.stdout);
  assert(jCap.confirmed === true || jCap.reconciliation_required === true, `unexpected capture state: ${cap.stdout}`);
  console.log("  PASS [6/8]: Capture vs cancellation race preserved payment without deadlocks");
}

async function testConcurrentDuplicateCaptures() {
  const key = `p4_conc_dup_${TAG}_7`;
  const setup = await runPsql(`
    with o as (
      select public.create_order(
        '${key}', '${USER_ID}', 'tok_c7', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
      ) as d
    ),
    i as (
      select public.begin_payment_initiation((d->>'order_id')::uuid, 'p4_pay_c7_${TAG}', 30) as init, d from o
    ),
    c as (
      select public.complete_payment_initiation((init->>'payment_id')::uuid, 'order_rzp_c7_${TAG}', '{}'::jsonb), d from i
    )
    select (d->>'order_id') || '|' || (d->>'total_paise') from c;
  `);
  assert(setup.code === 0, setup.stderr);
  const [orderId, totalStr] = setup.stdout.trim().split("|");
  const totalPaise = Number(totalStr);

  const [c1, c2] = await Promise.all([
    runPsql(`select public.mark_payment_captured('order_rzp_c7_${TAG}', 'pay_rzp_c7_a_${TAG}', ${totalPaise}, 'upi', '{}'::jsonb, 'INR')::text;`),
    runPsql(`select public.mark_payment_captured('order_rzp_c7_${TAG}', 'pay_rzp_c7_b_${TAG}', ${totalPaise}, 'card', '{}'::jsonb, 'INR')::text;`),
  ]);
  assert(c1.code === 0 && c2.code === 0, `multiple capture race failed: ${c1.stderr} | ${c2.stderr}`);

  const check = await runPsql(`
    select count(*)::text || '|' ||
           count(*) filter (where is_primary_capture = true)::text || '|' ||
           count(*) filter (where allocation_status = 'excess_duplicate')::text || '|' ||
           (select reconciliation_required::text from public.orders where id = '${orderId}')
    from public.payments
    where order_id = '${orderId}' and status = 'paid';
  `);
  assert(check.code === 0, check.stderr);
  assert(check.stdout === "2|1|1|true", `expected 2|1|1|true, got ${check.stdout}`);
  console.log("  PASS [7/8]: Concurrent distinct captures recorded 1 primary + 1 excess_duplicate");
}

async function testReconciliationWorkerContention() {
  const key = `p4_conc_rec_${TAG}_8`;
  const setup = await runPsql(`
    with o as (
      select public.create_order(
        '${key}', '${USER_ID}', 'tok_c8', '${CUSTOMER}'::jsonb, '${ADDRESS}'::jsonb, '${ITEMS}'::jsonb, null, null, null
      ) as d
    ),
    i as (
      select public.begin_payment_initiation((d->>'order_id')::uuid, 'p4_pay_c8_${TAG}', 30) as init, d from o
    )
    select public.fail_payment_initiation((init->>'payment_id')::uuid, 'outcome_unknown', 'TIMEOUT', 'Lost response')
    from i;
  `);
  assert(setup.code === 0, setup.stderr);

  const [w1, w2] = await Promise.all([
    runPsql(`select public.claim_reconciliation_candidates('worker-1', 20, 120)::text;`),
    runPsql(`select public.claim_reconciliation_candidates('worker-2', 20, 120)::text;`),
  ]);
  assert(w1.code === 0 && w2.code === 0, `reconciliation contention failed: ${w1.stderr} | ${w2.stderr}`);
  const p1 = new Set((JSON.parse(w1.stdout).payments || []).map((p) => p.payment_id));
  const p2 = new Set((JSON.parse(w2.stdout).payments || []).map((p) => p.payment_id));
  for (const id of p1) {
    assert(!p2.has(id), `reconciliation worker overlap on payment ${id}`);
  }
  console.log("  PASS [8/8]: Reconciliation workers claimed disjoint batches via SKIP LOCKED");
}

async function main() {
  console.log(`Running Phase 4 real concurrency tests against ${CONTAINER}/${DB}...`);
  await setupFixtures();
  await testConcurrentCheckoutIdempotency();
  await testConcurrentPaymentInitiation();
  await testConcurrentSamePaymentCapture();
  await testWebhookAndVerificationRace();
  await testCaptureVsExpiryRace();
  await testCaptureVsCancellationRace();
  await testConcurrentDuplicateCaptures();
  await testReconciliationWorkerContention();
  console.log("ALL_PHASE4_CONCURRENCY_TESTS_PASSED");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
