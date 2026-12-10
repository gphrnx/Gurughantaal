import { spawn } from "node:child_process";

const CONTAINER = process.env.PG_CONTAINER || "vasudhaiva-pg";
const DB = process.env.PG_DB || "vasudhaiva_phase2_fresh";
const PGUSER = process.env.PG_USER || "postgres";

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

async function main() {
  console.log(`Running Phase 2 real concurrency tests against ${CONTAINER}/${DB}...`);

  // Setup fixtures in DB
  const setupRes = await runPsql(`
    insert into auth.users (id, email, raw_user_meta_data) values
      ('22222222-2222-4222-8222-222222222222', 'staff@example.test', '{"full_name":"Staff User"}'),
      ('33333333-3333-4333-8333-333333333333', 'customer@example.test', '{"full_name":"Customer User"}')
    on conflict (id) do nothing;
    insert into public.user_roles (user_id, role) values
      ('22222222-2222-4222-8222-222222222222', 'staff')
    on conflict (user_id, role) do nothing;

    do $$
    declare
      v_frag uuid;
      v_prod uuid;
      v_var_a uuid;
      v_var_b uuid;
    begin
      select id into v_frag from public.fragrances limit 1;
      insert into public.products (fragrance_id, slug, product_type, status, published_at)
      values (v_frag, 'p2-conc-prod', 'agarbatti', 'published', now())
      returning id into v_prod;

      insert into public.product_variants (product_id, sku, pack_label, mrp_paise, price_paise, stock_available, stock_reserved, active)
      values
        (v_prod, 'P2-CONC-A', 'Pack A', 10000, 10000, 1, 0, true),
        (v_prod, 'P2-CONC-B', 'Pack B', 10000, 10000, 10, 0, true);
    end $$;

    select id::text from public.product_variants where sku in ('P2-CONC-A', 'P2-CONC-B') order by sku asc;
  `);
  assert(setupRes.code === 0, `Setup failed: ${setupRes.stderr}`);
  const [varA, varB] = setupRes.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
  assert(varA && varB, "Expected varA and varB");

  // ── Test 1: Two customers purchasing the final available unit simultaneously ──
  {
    const mkOrderSql = (idem, email) => `
      BEGIN;
      SELECT public.create_order(
        '${idem}',
        '33333333-3333-4333-8333-333333333333',
        null,
        '{"name":"Buyer","email":"${email}","phone":"+919876543210"}'::jsonb,
        '{"fullName":"Buyer","phone":"+919876543210","email":"${email}","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
        jsonb_build_array(jsonb_build_object('variantId', '${varA}', 'quantity', 1)),
        null
      );
      SELECT pg_sleep(0.2);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([
      runPsql(mkOrderSql("p2_conc_last_unit_01", "b1@example.test")),
      runPsql(mkOrderSql("p2_conc_last_unit_02", "b2@example.test")),
    ]);
    const okCount = [r1, r2].filter((r) => r.code === 0).length;
    const failCount = [r1, r2].filter((r) => r.code !== 0 && r.stderr.includes("INSUFFICIENT_STOCK")).length;
    assert(okCount === 1 && failCount === 1, `Last unit race: ok=${okCount}, fail=${failCount}, r1=${r1.stderr}, r2=${r2.stderr}`);
    console.log("  PASS: Concurrent last-unit purchase (1 succeeded, 1 rejected INSUFFICIENT_STOCK)");
  }

  // ── Test 2: Simultaneous administrative stock adjustments ──
  {
    const mkAdjSql = (delta, note) => `
      BEGIN;
      SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
      SET LOCAL ROLE authenticated;
      SELECT public.admin_adjust_stock('${varB}', ${delta}, 'restock', '${note}');
      SELECT pg_sleep(0.2);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([
      runPsql(mkAdjSql(5, "conc-adj-1")),
      runPsql(mkAdjSql(7, "conc-adj-2")),
    ]);
    assert(r1.code === 0 && r2.code === 0, `Concurrent admin_adjust_stock failed: ${r1.stderr} | ${r2.stderr}`);
    const check = await runPsql(`select stock_available from public.product_variants where id = '${varB}';`);
    assert(Number(check.stdout) === 22, `Expected stock_available=22 (10+5+7), got ${check.stdout}`);
    console.log("  PASS: Simultaneous administrative stock adjustments (10 + 5 + 7 = 22)");
  }

  // ── Test 3: Checkout concurrent with administrative stock decrease ──
  {
    // varB has 22 available, 0 reserved. Order reserves 15; admin tries -10 concurrently.
    const orderSql = `
      BEGIN;
      SELECT public.create_order(
        'p2_conc_chk_adj_0001',
        '33333333-3333-4333-8333-333333333333',
        null,
        '{"name":"Buyer","email":"b3@example.test","phone":"+919876543210"}'::jsonb,
        '{"fullName":"Buyer","phone":"+919876543210","email":"b3@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
        jsonb_build_array(jsonb_build_object('variantId', '${varB}', 'quantity', 15)),
        null
      );
      SELECT pg_sleep(0.25);
      COMMIT;
    `;
    const adjSql = `
      BEGIN;
      SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
      SET LOCAL ROLE authenticated;
      SELECT public.admin_adjust_stock('${varB}', -10, 'adjustment', 'conc-dec');
      SELECT pg_sleep(0.25);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([runPsql(orderSql), runPsql(adjSql)]);
    // Exactly one should succeed and the other must fail with INSUFFICIENT_STOCK or STOCK_BELOW_RESERVED
    const oneOk = (r1.code === 0) !== (r2.code === 0);
    assert(oneOk, `Expected mutually exclusive outcome: r1=${r1.code}(${r1.stderr}) r2=${r2.code}(${r2.stderr})`);
    console.log("  PASS: Checkout concurrent with admin stock decrease serialized without oversell");
  }

  // ── Test 4: Orders with overlapping variants in reversed input order (no deadlock) ──
  {
    await runPsql(`
      update public.product_variants set stock_available = 50, stock_reserved = 0 where id in ('${varA}', '${varB}');
    `);
    const mkRevSql = (idem, first, second) => `
      BEGIN;
      SELECT public.create_order(
        '${idem}',
        '33333333-3333-4333-8333-333333333333',
        null,
        '{"name":"Buyer","email":"rev@example.test","phone":"+919876543210"}'::jsonb,
        '{"fullName":"Buyer","phone":"+919876543210","email":"rev@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
        jsonb_build_array(
          jsonb_build_object('variantId', '${first}', 'quantity', 1),
          jsonb_build_object('variantId', '${second}', 'quantity', 1)
        ),
        null
      );
      SELECT pg_sleep(0.2);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([
      runPsql(mkRevSql("p2_conc_rev_0001", varA, varB)),
      runPsql(mkRevSql("p2_conc_rev_0002", varB, varA)),
    ]);
    assert(r1.code === 0 && r2.code === 0, `Reversed-order checkout deadlock/failure: ${r1.stderr} | ${r2.stderr}`);
    assert(!r1.stderr.includes("deadlock") && !r2.stderr.includes("deadlock"), "Deadlock detected!");
    console.log("  PASS: Overlapping variants in reversed order completed with zero deadlocks");
  }

  // ── Test 5: Concurrent mark_payment_captured and release_expired_reservations ──
  {
    const prep = await runPsql(`
      do $$
      declare v_res jsonb; v_oid uuid;
      begin
        v_res := public.create_order(
          'p2_conc_cap_exp_0001',
          '33333333-3333-4333-8333-333333333333',
          null,
          '{"name":"CapExp","email":"capexp@example.test","phone":"+919876543210"}'::jsonb,
          '{"fullName":"CapExp","phone":"+919876543210","email":"capexp@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
          jsonb_build_array(jsonb_build_object('variantId', '${varA}', 'quantity', 2)),
          null
        );
        v_oid := (v_res->>'order_id')::uuid;
        insert into public.payments (order_id, provider_order_id, amount_paise, status)
        values (v_oid, 'rzp_conc_cap_exp', (v_res->>'total_paise')::integer, 'pending');
        update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id = v_oid;
      end $$;
      select total_paise::text from public.orders where idempotency_key = 'p2_conc_cap_exp_0001';
    `);
    const totalPaise = Number(prep.stdout);
    const [r1, r2] = await Promise.all([
      runPsql(`BEGIN; SELECT public.mark_payment_captured('rzp_conc_cap_exp', 'pay_conc_cap_exp', ${totalPaise}, 'upi'); SELECT pg_sleep(0.2); COMMIT;`),
      runPsql(`BEGIN; SELECT public.release_expired_reservations(); SELECT pg_sleep(0.2); COMMIT;`),
    ]);
    assert(r1.code === 0 && r2.code === 0, `Concurrent capture/expiry failed: ${r1.stderr} | ${r2.stderr}`);
    const state = await runPsql(`select payment_status || ':' || fulfilment_status from public.orders where idempotency_key = 'p2_conc_cap_exp_0001';`);
    assert(state.stdout === "paid:confirmed", `Expected paid:confirmed, got ${state.stdout}`);
    console.log("  PASS: Concurrent mark_payment_captured & release_expired_reservations serialized cleanly");
  }

  // ── Test 6: Concurrent admin_cancel_order and release_expired_reservations ──
  {
    const prep = await runPsql(`
      do $$
      declare v_res jsonb; v_oid uuid;
      begin
        v_res := public.create_order(
          'p2_conc_can_exp_0001',
          '33333333-3333-4333-8333-333333333333',
          null,
          '{"name":"CanExp","email":"canexp@example.test","phone":"+919876543210"}'::jsonb,
          '{"fullName":"CanExp","phone":"+919876543210","email":"canexp@example.test","line1":"1 Road","city":"Mumbai","state":"MH","postalCode":"400001"}'::jsonb,
          jsonb_build_array(jsonb_build_object('variantId', '${varA}', 'quantity', 2)),
          null
        );
        v_oid := (v_res->>'order_id')::uuid;
        update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id = v_oid;
      end $$;
      select id::text from public.orders where idempotency_key = 'p2_conc_can_exp_0001';
    `);
    const oid = prep.stdout.trim();
    const [r1, r2] = await Promise.all([
      runPsql(`BEGIN; SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true); SET LOCAL ROLE authenticated; SELECT public.admin_cancel_order('${oid}', 'Admin cancel'); SELECT pg_sleep(0.2); COMMIT;`),
      runPsql(`BEGIN; SELECT public.release_expired_reservations(); SELECT pg_sleep(0.2); COMMIT;`),
    ]);
    assert(r1.code === 0 && r2.code === 0, `Concurrent cancel/expiry failed: ${r1.stderr} | ${r2.stderr}`);
    console.log("  PASS: Concurrent admin_cancel_order & release_expired_reservations completed with zero deadlocks");
  }

  // ── Test 7: Concurrent product image ordering ──
  {
    const prep = await runPsql(`
      do $$
      declare v_pid uuid;
      begin
        select id into v_pid from public.products where slug = 'p2-conc-prod';
        insert into public.product_images (product_id, url, position) values
          (v_pid, 'https://example.test/c1.jpg', 0),
          (v_pid, 'https://example.test/c2.jpg', 1),
          (v_pid, 'https://example.test/c3.jpg', 2);
      end $$;
      select p.id::text || ',' || i.id::text
      from public.products p
      join public.product_images i on i.product_id = p.id
      where p.slug = 'p2-conc-prod' and i.position = 1;
    `);
    const [pid, imgId] = prep.stdout.split(",");
    const mkSwapSql = (dir) => `
      BEGIN;
      SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
      SET LOCAL ROLE authenticated;
      SELECT public.admin_swap_product_image_positions('${pid}', '${imgId}', ${dir});
      SELECT pg_sleep(0.2);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([runPsql(mkSwapSql(-1)), runPsql(mkSwapSql(1))]);
    assert(r1.code === 0 && r2.code === 0, `Concurrent image swap failed: ${r1.stderr} | ${r2.stderr}`);
    console.log("  PASS: Concurrent product image ordering serialized without unique violation");
  }

  // ── Test 8: Concurrent default address selection ──
  {
    const prep = await runPsql(`
      insert into public.addresses (user_id, recipient_name, phone, line1, city, state, postal_code, is_default)
      values
        ('33333333-3333-4333-8333-333333333333', 'A1', '+919876543210', 'L1', 'Mumbai', 'MH', '400001', true),
        ('33333333-3333-4333-8333-333333333333', 'A2', '+919876543210', 'L2', 'Pune', 'MH', '411001', false);
      select id::text from public.addresses where user_id = '33333333-3333-4333-8333-333333333333' order by recipient_name asc;
    `);
    const [a1, a2] = prep.stdout.split("\n").map((s) => s.trim()).filter(Boolean);
    const mkAddrSql = (aid) => `
      BEGIN;
      SELECT set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
      SET LOCAL ROLE authenticated;
      SELECT public.set_default_address('${aid}');
      SELECT pg_sleep(0.2);
      COMMIT;
    `;
    const [r1, r2] = await Promise.all([runPsql(mkAddrSql(a1)), runPsql(mkAddrSql(a2))]);
    assert(r1.code === 0 && r2.code === 0, `Concurrent set_default_address failed: ${r1.stderr} | ${r2.stderr}`);
    const defCnt = await runPsql(`select count(*) from public.addresses where user_id = '33333333-3333-4333-8333-333333333333' and is_default = true;`);
    assert(Number(defCnt.stdout) === 1, `Expected 1 default address, got ${defCnt.stdout}`);
    console.log("  PASS: Concurrent default address selection preserved single default");
  }

  console.log("PHASE2_CONCURRENCY_TESTS_PASSED");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
