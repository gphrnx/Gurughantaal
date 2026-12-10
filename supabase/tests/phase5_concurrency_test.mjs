// Phase 5 Genuine Concurrency Test Suite
// Runs genuinely overlapping independent PostgreSQL connections against `vasudhaiva-pg`.

import { spawn } from "node:child_process";

const CONTAINER = process.env.PG_CONTAINER || "vasudhaiva-pg";
const DB = process.env.PG_DB || "vasudhaiva_phase5_fresh";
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

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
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

const ADMIN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb501";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa501";
const CAT_ID = "cccccccc-cccc-4ccc-8ccc-ccccccccc501";
const FRAG_ID = "ffffffff-ffff-4fff-8fff-fffffffff501";
const PROD_ID = "dddddddd-dddd-4ddd-8ddd-ddddddddd501";
const VAR_ID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeee501";

async function setupFixture() {
  const res = await runPsql(`
    insert into auth.users (id, email) values
      ('${ADMIN_ID}', 'p5c_admin_${TAG}@example.test'),
      ('${USER_ID}', 'p5c_user_${TAG}@example.test')
    on conflict (id) do nothing;
    insert into public.profiles (id, full_name, email) values
      ('${ADMIN_ID}', 'P5C Admin', 'p5c_admin_${TAG}@example.test'),
      ('${USER_ID}', 'P5C User', 'p5c_user_${TAG}@example.test')
    on conflict (id) do nothing;
    insert into public.user_roles (user_id, role) values ('${ADMIN_ID}', 'admin')
    on conflict do nothing;
    insert into public.fragrances (id, slug, hindi_name, english_name, category) values ('${FRAG_ID}', 'p5c-frag-${TAG}', 'पी5सी', 'P5C Frag', 'spiritual')
    on conflict (id) do nothing;
    insert into public.categories (id, slug, name, active) values ('${CAT_ID}', 'p5c-cat-${TAG}', 'P5C Cat', true)
    on conflict (id) do nothing;
    insert into public.products (id, fragrance_id, category_id, slug, product_type, status, published_at)
    values ('${PROD_ID}', '${FRAG_ID}', '${CAT_ID}', 'p5c-prod-${TAG}', 'agarbatti', 'published', timezone('utc', now()))
    on conflict (id) do nothing;
    insert into public.product_variants (id, product_id, sku, pack_label, price_paise, mrp_paise, tax_rate_bps, stock_available, stock_reserved, active)
    values ('${VAR_ID}', '${PROD_ID}', 'P5C-${TAG}', '12ml', 100000, 110000, 1800, 20, 0, true)
    on conflict (id) do nothing;
  `);
  assert(res.code === 0, `setup failed: ${res.stderr}`);
}

async function createPaidOrder(suffix) {
  const res = await runPsql(`
    do $$
    declare
      v_ord jsonb;
      v_oid uuid;
      v_tot integer;
    begin
      v_ord := public.create_order(
        'p5c_${TAG}_${suffix}',
        '${USER_ID}'::uuid,
        null,
        jsonb_build_object('name', 'P5C', 'email', 'p5c_${TAG}@example.test', 'phone', '9876543210'),
        jsonb_build_object('fullName', 'P5C', 'phone', '9876543210', 'email', 'p5c_${TAG}@example.test', 'line1', '123 Rd', 'city', 'Varanasi', 'state', 'UP', 'postalCode', '221001'),
        jsonb_build_array(jsonb_build_object('variantId', '${VAR_ID}'::uuid, 'quantity', 1)),
        null, null
      );
      v_oid := (v_ord->>'order_id')::uuid;
      v_tot := (v_ord->>'total_paise')::integer;
      insert into public.payments (order_id, provider, provider_order_id, amount_paise, status, initiation_status)
      values (v_oid, 'razorpay', 'order_p5c_${TAG}_${suffix}', v_tot, 'pending', 'provider_order_created');
      perform public.mark_payment_captured('order_p5c_${TAG}_${suffix}', 'pay_p5c_${TAG}_${suffix}', v_tot, 'upi', '{}'::jsonb, 'INR');
    end $$;
    select o.id || '|' || p.id || '|' || p.amount_paise
    from public.orders o
    join public.payments p on p.order_id = o.id
    where p.provider_order_id = 'order_p5c_${TAG}_${suffix}';
  `);
  assert(res.code === 0, `createPaidOrder failed: ${res.stderr}`);
  const [orderId, paymentId, amountStr] = res.stdout.split("\n").pop().split("|");
  return { orderId, paymentId, amount: Number(amountStr) };
}

async function testConcurrentOverRefund() {
  const { orderId, paymentId, amount } = await createPaidOrder("over");
  const seventyPct = Math.floor(amount * 0.7);
  const q = (key) => `
    set statement_timeout = '5s';
    set lock_timeout = '4s';
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    select (public.admin_initiate_refund('${orderId}', '${paymentId}', ${seventyPct}, 'Concurrent 70%', '${key}_${TAG}')->>'refund_id');
  `;
  const [r1, r2] = await Promise.all([runPsql(q("k1")), runPsql(q("k2"))]);
  const successes = [r1, r2].filter((r) => r.code === 0).length;
  const failures = [r1, r2].filter((r) => r.code !== 0 && r.stderr.includes("REFUND_EXCEEDS_PAYMENT")).length;
  assert(successes === 1 && failures === 1, `Expected 1 success & 1 REFUND_EXCEEDS_PAYMENT, got s=${successes} f=${failures}`);
  console.log("PASS 1: Concurrent refund initiation prevents over-refunding (70% + 70%)");
}

async function testConcurrentSameIdempotencyKey() {
  const { orderId, paymentId } = await createPaidOrder("idem");
  const q = `
    set statement_timeout = '5s';
    set lock_timeout = '4s';
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    select (public.admin_initiate_refund('${orderId}', '${paymentId}', 10000, 'Double click', 'same_key_${TAG}')->>'refund_id');
  `;
  const [r1, r2] = await Promise.all([runPsql(q), runPsql(q)]);
  const successes = [r1, r2].filter((r) => r.code === 0).length;
  const inProgress = [r1, r2].filter((r) => r.code !== 0 && r.stderr.includes("REFUND_IN_PROGRESS")).length;
  assert(successes === 1 && inProgress === 1, `Expected 1 success & 1 REFUND_IN_PROGRESS, got s=${successes} p=${inProgress}`);
  console.log("PASS 2: Concurrent duplicate submission with same key creates 1 reservation");
}

async function testUnresolvedOutcomeUnknownBlocksSpend() {
  const { orderId, paymentId, amount } = await createPaidOrder("unk");
  const half = Math.floor(amount * 0.6);
  const setup = await runPsql(`
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    do $$
    declare v_res jsonb;
    begin
      v_res := public.admin_initiate_refund('${orderId}', '${paymentId}', ${half}, 'Timeout test', 'unk1_${TAG}');
      perform public.admin_finalize_refund((v_res->>'refund_id')::uuid, 'outcome_unknown', null, null, '{}'::jsonb, 'TIMEOUT', 'timed out');
    end $$;
  `);
  assert(setup.code === 0, `unk setup failed: ${setup.stderr}`);

  const second = await runPsql(`
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    select public.admin_initiate_refund('${orderId}', '${paymentId}', ${half}, 'Second spend', 'unk2_${TAG}');
  `);
  assert(second.code !== 0 && second.stderr.includes("REFUND_EXCEEDS_PAYMENT"), "Expected unresolved outcome_unknown to block double spend");
  console.log("PASS 3: Unresolved outcome_unknown commitment cannot be spent twice");
}

async function testConcurrentRefundWebhooks() {
  const { paymentId } = await createPaidOrder("wh");
  const q = `
    set statement_timeout = '5s';
    set lock_timeout = '4s';
    select public.process_refund_webhook('pay_p5c_${TAG}_wh', 'rfnd_wh_${TAG}', 25000, '{}'::jsonb, 'processed');
  `;
  const [r1, r2] = await Promise.all([runPsql(q), runPsql(q)]);
  assert(r1.code === 0 && r2.code === 0, "Expected both webhooks to succeed idempotently");
  const countRes = await runPsql(`select count(*) from public.refunds where payment_id = '${paymentId}' and provider_refund_id = 'rfnd_wh_${TAG}';`);
  assert(countRes.stdout.trim() === "1", `Expected 1 refund row, got ${countRes.stdout}`);
  console.log("PASS 4: Concurrent duplicate refund webhooks produce 1 refund row");
}

async function testConcurrentShipmentsAndInvoices() {
  const { orderId } = await createPaidOrder("shipinv");
  const sq = (courier) => `
    set statement_timeout = '5s';
    set lock_timeout = '4s';
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    select public.admin_upsert_shipment('${orderId}', '${courier}', 'TRK-${TAG}', 'https://track.example/${TAG}', 'in_transit');
  `;
  const [s1, s2] = await Promise.all([runPsql(sq("Delhivery")), runPsql(sq("BlueDart"))]);
  assert(s1.code === 0 && s2.code === 0, "Expected concurrent shipment upserts to serialize cleanly");
  const shipCount = await runPsql(`select count(*) from public.shipments where order_id = '${orderId}';`);
  assert(shipCount.stdout.trim() === "1", `Expected 1 shipment row, got ${shipCount.stdout}`);

  const iq = `
    set statement_timeout = '5s';
    set lock_timeout = '4s';
    select set_config('request.jwt.claim.sub', '${ADMIN_ID}', false);
    select (public.issue_order_invoice('${orderId}')->>'invoice_number');
  `;
  const [i1, i2] = await Promise.all([runPsql(iq), runPsql(iq)]);
  assert(i1.code === 0 && i2.code === 0, "Expected concurrent invoice issuance to succeed");
  assert(i1.stdout === i2.stdout, `Expected identical invoice number, got ${i1.stdout} vs ${i2.stdout}`);
  console.log("PASS 5: Concurrent shipment upserts and invoice issuance remain 1:1 and deterministic");
}

await setupFixture();
await testConcurrentOverRefund();
await testConcurrentSameIdempotencyKey();
await testUnresolvedOutcomeUnknownBlocksSpend();
await testConcurrentRefundWebhooks();
await testConcurrentShipmentsAndInvoices();
console.log("ALL PHASE 5 CONCURRENCY TESTS PASSED (5/5)");
