-- Local Postgres harness for validating migrations without a hosted Supabase
-- project. Creates the auth/storage shapes and roles that Supabase provides,
-- then the migrations and seed are applied on top.
--
-- Usage (throwaway database):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/harness_stub.sql

create extension if not exists citext;
create extension if not exists pgcrypto;

create schema if not exists auth;
create schema if not exists storage;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    create role supabase_auth_admin nologin;
  end if;
end;
$$;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

-- Mirrors Supabase's auth.uid(): reads the caller identity from the request
-- JWT claims. Tests set it with set_config().
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

alter table storage.objects enable row level security;
