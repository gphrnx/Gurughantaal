-- Phase 6: Authentication, Authorization, RLS & Privacy Hardening
-- Incremental, non-destructive migration.

-- ─────────────────────────────────────────────────────────────
-- 1. Harden user_deletion_requests grants & RLS (Phase 6C/6F)
-- ─────────────────────────────────────────────────────────────
alter table public.user_deletion_requests
  add column if not exists admin_notes text;

revoke update, delete on public.user_deletion_requests from authenticated;
revoke all on public.user_deletion_requests from anon;

drop policy if exists deletion_requests_insert on public.user_deletion_requests;
create policy deletion_requests_insert on public.user_deletion_requests
  for insert
  with check (
    user_id = auth.uid()
    and status = 'requested'
    and reviewed_at is null
    and reviewed_by is null
    and admin_notes is null
  );

-- ─────────────────────────────────────────────────────────────
-- 2. Admin RPC to process deletion requests & anonymize PII (Phase 6F)
--    Preserves orders, order_items, payments, refunds, invoices, audit_logs.
-- ─────────────────────────────────────────────────────────────
create or replace function public.admin_process_deletion_request(
  p_request_id uuid,
  p_status text,
  p_admin_notes text default null,
  p_anonymize boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.user_deletion_requests%rowtype;
  v_now timestamptz := timezone('utc', now());
  v_anon_email text;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  if p_status not in ('in_review', 'completed', 'rejected') then
    raise exception 'INVALID_DELETION_STATUS';
  end if;

  select * into v_req from public.user_deletion_requests where id = p_request_id for update;
  if not found then
    raise exception 'DELETION_REQUEST_NOT_FOUND';
  end if;

  update public.user_deletion_requests
    set status = p_status,
        admin_notes = coalesce(nullif(trim(coalesce(p_admin_notes, '')), ''), admin_notes),
        reviewed_at = case when p_status in ('completed', 'rejected') then v_now else reviewed_at end,
        reviewed_by = case when p_status in ('completed', 'rejected') then auth.uid() else reviewed_by end
    where id = p_request_id;

  if p_status = 'completed' and p_anonymize then
    v_anon_email := 'deleted-' || replace(v_req.user_id::text, '-', '') || '@anonymized.local';

    update public.profiles
      set full_name = 'Deleted Account',
          email = v_anon_email,
          phone = null
      where id = v_req.user_id;

    delete from public.addresses where user_id = v_req.user_id;
    delete from public.wishlists where user_id = v_req.user_id;
    delete from public.carts where user_id = v_req.user_id;
  end if;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(),
    'deletion_request.processed',
    'user_deletion_request',
    p_request_id::text,
    jsonb_build_object('status', v_req.status, 'user_id', v_req.user_id),
    jsonb_build_object('status', p_status, 'anonymized', (p_status = 'completed' and p_anonymize))
  );

  return jsonb_build_object(
    'request_id', p_request_id,
    'status', p_status,
    'anonymized', (p_status = 'completed' and p_anonymize)
  );
end;
$$;

revoke all on function public.admin_process_deletion_request(uuid, text, text, boolean) from public;
revoke all on function public.admin_process_deletion_request(uuid, text, text, boolean) from anon;
grant execute on function public.admin_process_deletion_request(uuid, text, text, boolean) to authenticated;
