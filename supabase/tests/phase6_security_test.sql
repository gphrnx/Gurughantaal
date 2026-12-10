-- Phase 6 Security & RLS Regression Test Suite

do $$
declare
  v_admin_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06';
  v_user_a uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa06';
  v_user_b uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccc06';
  v_req_id uuid;
  v_count integer;
  v_email text;
begin
  insert into auth.users (id, email) values
    (v_admin_id, 'p6admin@example.test'),
    (v_user_a, 'p6usera@example.test'),
    (v_user_b, 'p6userb@example.test')
  on conflict (id) do nothing;

  insert into public.profiles (id, full_name, email) values
    (v_admin_id, 'P6 Admin', 'p6admin@example.test'),
    (v_user_a, 'P6 User A', 'p6usera@example.test'),
    (v_user_b, 'P6 User B', 'p6userb@example.test')
  on conflict (id) do nothing;

  insert into public.user_roles (user_id, role) values (v_admin_id, 'admin') on conflict do nothing;

  -- 1. Verify anon cannot execute privileged RPCs
  if has_function_privilege('anon', 'public.admin_initiate_refund(uuid,uuid,integer,text,text)', 'execute') then
    raise exception 'SECURITY FAILED: anon can execute admin_initiate_refund';
  end if;
  if has_function_privilege('anon', 'public.admin_finalize_refund(uuid,text,text,text,jsonb,text,text)', 'execute') then
    raise exception 'SECURITY FAILED: anon can execute admin_finalize_refund';
  end if;
  if has_function_privilege('anon', 'public.admin_process_deletion_request(uuid,text,text,boolean)', 'execute') then
    raise exception 'SECURITY FAILED: anon can execute admin_process_deletion_request';
  end if;
  if has_function_privilege('anon', 'public.process_refund_webhook(text,text,integer,jsonb,text)', 'execute') then
    raise exception 'SECURITY FAILED: anon can execute process_refund_webhook';
  end if;
  if has_function_privilege('anon', 'public.issue_order_invoice(uuid)', 'execute') then
    raise exception 'SECURITY FAILED: anon can execute issue_order_invoice';
  end if;

  -- 2. Verify authenticated customer cannot update user_deletion_requests directly
  if has_table_privilege('authenticated', 'public.user_deletion_requests', 'UPDATE') then
    raise exception 'SECURITY FAILED: authenticated still has UPDATE grant on user_deletion_requests';
  end if;

  -- 3. Customer A inserts a valid deletion request under authenticated role
  perform set_config('request.jwt.claim.sub', v_user_a::text, true);
  execute 'set local role authenticated';

  -- Attempted forged status='completed' must fail RLS
  begin
    insert into public.user_deletion_requests (user_id, reason, status)
    values (v_user_a, 'Forged', 'completed');
    raise exception 'SECURITY FAILED: customer inserted forged completed deletion request';
  exception when insufficient_privilege then
    null;
  end;

  -- Valid insert succeeds
  insert into public.user_deletion_requests (user_id, reason, status)
  values (v_user_a, 'Privacy request', 'requested')
  returning id into v_req_id;

  -- Cross-customer read must see 0 rows for User B
  perform set_config('request.jwt.claim.sub', v_user_b::text, true);
  select count(*) into v_count from public.user_deletion_requests where id = v_req_id;
  if v_count <> 0 then
    raise exception 'SECURITY FAILED: User B could read User A deletion request';
  end if;

  -- Non-admin cannot call admin_process_deletion_request
  begin
    perform public.admin_process_deletion_request(v_req_id, 'completed', 'hacked', true);
    raise exception 'SECURITY FAILED: non-admin executed admin_process_deletion_request';
  exception when others then
    if sqlerrm not like '%FORBIDDEN%' then raise; end if;
  end;

  reset role;

  -- 4. Admin processes and anonymizes User A
  perform set_config('request.jwt.claim.sub', v_admin_id::text, true);
  perform public.admin_process_deletion_request(v_req_id, 'completed', 'Verified & anonymized', true);
  select email into v_email from public.profiles where id = v_user_a;
  if v_email not like 'deleted-%@anonymized.local' then
    raise exception 'TEST FAILED: expected anonymized email, got %', v_email;
  end if;

  raise notice 'PHASE6_SECURITY_TESTS_PASSED';
end;
$$;
