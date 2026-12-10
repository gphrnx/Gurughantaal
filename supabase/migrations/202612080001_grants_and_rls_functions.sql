-- Phase 1.1: Explicit table grants, anon RLS helper fix, and function privilege hygiene
-- Non-destructive, incremental migration. Preserves existing data and RLS policies.

-- 1. Allow authenticated users to submit and view their own deletion requests
--    (RLS policies deletion_requests_own, deletion_requests_insert, deletion_requests_admin
--     restrict rows to user_id = auth.uid() or public.is_admin()).
grant select, insert, update on public.user_deletion_requests to authenticated;

-- 2. Allow authenticated staff/admins to manage fragrances
--    (RLS policy fragrances_staff_write restricts writes to public.is_staff()).
grant insert, update, delete on public.fragrances to authenticated;

-- 3. Allow authenticated users/staff to read coupon redemptions
--    (RLS policy coupon_redemptions_own_read restricts rows to user_id = auth.uid() or public.is_staff()).
--    Writes remain restricted to SECURITY DEFINER commerce functions / service_role.
grant select on public.coupon_redemptions to authenticated;

-- 4. Allow authenticated staff to read stock reservations
--    (RLS policy stock_reservations_staff_read restricts rows to public.is_staff()).
grant select on public.stock_reservations to authenticated;

-- 5. Public catalogue/content RLS policies (fragrances_public_read, categories_public_read,
--    products_public_read, variants_public_read, images_public_read, content_public_read)
--    evaluate `public.is_staff()` in their USING clause. Without EXECUTE for `anon`,
--    PostgreSQL raises `permission denied for function is_staff` when scanning non-public rows.
--    `is_staff()` checks `user_id = auth.uid()`, which always returns false for `anon`.
grant execute on function public.is_staff() to anon;

-- 6. content_admin_write was FOR ALL using is_admin(), which caused anon SELECTs
--    on content_pages to evaluate is_admin() (denied for anon). Since
--    content_public_read already covers SELECT for is_staff() (admin + staff),
--    restrict content_admin_write to INSERT, UPDATE, and DELETE.
drop policy if exists content_admin_write on public.content_pages;
create policy content_admin_insert on public.content_pages
  for insert with check (public.is_admin());
create policy content_admin_update on public.content_pages
  for update using (public.is_admin()) with check (public.is_admin());
create policy content_admin_delete on public.content_pages
  for delete using (public.is_admin());

-- 7. Revoke unnecessary PUBLIC execute privileges on trigger functions.
revoke all on function public.set_updated_at() from public;
revoke all on function public.log_order_status_change() from public;
revoke all on function public.handle_new_user() from public;
