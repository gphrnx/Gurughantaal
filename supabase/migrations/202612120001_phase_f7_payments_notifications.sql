-- Phase F7: Payments & Notifications hardening
-- Adds signature verification tracking on public.payments, admin/service-role helper RPC,
-- notification metadata/updated_at, and indexes for admin payment/webhook/notification queries.

alter table public.payments
  add column if not exists signature_verified boolean not null default false,
  add column if not exists signature_verified_at timestamptz;

alter table public.notification_logs
  add column if not exists metadata jsonb,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'notification_logs_updated_at'
      and tgrelid = 'public.notification_logs'::regclass
  ) then
    create trigger notification_logs_updated_at
      before update on public.notification_logs
      for each row execute function public.set_updated_at();
  end if;
end $$;

create index if not exists payments_status_created_idx
  on public.payments (status, created_at desc);

create index if not exists payment_events_created_idx
  on public.payment_events (created_at desc);

create index if not exists notification_logs_order_created_idx
  on public.notification_logs (order_id, created_at desc);

create or replace function public.record_payment_signature_verified(
  p_provider_order_id text,
  p_provider_payment_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.payments
     set signature_verified = true,
         signature_verified_at = coalesce(signature_verified_at, timezone('utc', now())),
         provider_payment_id = coalesce(provider_payment_id, p_provider_payment_id),
         updated_at = timezone('utc', now())
   where provider_order_id = p_provider_order_id;
end;
$$;

revoke all on function public.record_payment_signature_verified(text, text) from public, anon, authenticated;
grant execute on function public.record_payment_signature_verified(text, text) to service_role;
