# Admin Bootstrap Guide

## Why a Bootstrap Step Is Required
- New signups via `/signup` trigger `public.handle_new_user()`, which **only** inserts `'customer'` into `public.user_roles`.
- `public.user_roles` has RLS enabled (`roles_admin_all`), requiring `public.is_admin()` to insert or modify roles.
- Therefore, **no user can self-assign `admin` from the browser**, and the very first administrator must be promoted out-of-band using privileged database access.

## Step 1: Create the Owner User Account
1. Start the app with Supabase configured (`.env.local`).
2. Visit `/signup` and register with the owner's email and password (or create the user in Supabase Studio → Authentication → Users).
3. Confirm the user's email if email confirmation is enabled.

## Step 2: Grant the `admin` Role via Privileged SQL
In the Supabase SQL Editor (or local `psql` as `postgres` / `service_role`), run:
```sql
insert into public.user_roles (user_id, role)
select id, 'admin'::public.app_role
from auth.users
where email = 'owner@example.com'
on conflict (user_id, role) do nothing;
```
Verify the role assignment:
```sql
select u.email, r.role
from auth.users u
join public.user_roles r on r.user_id = u.id
where u.email = 'owner@example.com';
```

## Step 3: Sign In to `/admin`
1. Navigate to `/login?next=/admin` (there is no separate admin login URL).
2. Sign in with the owner's email and password.
3. You will be redirected to `/admin` with full `Administrator` (`isSuperAdmin`) access.

## Step 4: Managing Additional Staff / Admins
Once the first admin is active:
- Go to `/admin/customers` to grant or revoke `staff` or `admin` roles for other registered users.
- Built-in safeguards prevent an admin from revoking their own role (`self_role`) or removing the last remaining `admin` (`last_admin`).
- Never commit test admin credentials or service-role keys to version control.
