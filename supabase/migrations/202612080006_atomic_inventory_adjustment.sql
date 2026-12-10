-- Phase 2C: Atomic administrative stock adjustment RPC

create or replace function public.admin_adjust_stock(
  p_variant_id uuid,
  p_delta integer,
  p_reason public.inventory_reason default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_variant public.product_variants%rowtype;
  v_stock_before integer;
  v_stock_after integer;
  v_reason public.inventory_reason;
begin
  if not public.is_staff() then
    raise exception 'FORBIDDEN';
  end if;

  if p_variant_id is null then
    raise exception 'INVALID_VARIANT';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'INVALID_DELTA';
  end if;

  v_reason := coalesce(
    p_reason,
    case when p_delta > 0 then 'restock'::public.inventory_reason else 'adjustment'::public.inventory_reason end
  );

  select * into v_variant
    from public.product_variants
    where id = p_variant_id
    for update;

  if not found then
    raise exception 'VARIANT_NOT_FOUND';
  end if;

  v_stock_before := v_variant.stock_available;
  v_stock_after := v_stock_before + p_delta;

  if v_stock_after < 0 then
    raise exception 'NEGATIVE_STOCK';
  end if;

  if v_stock_after < v_variant.stock_reserved then
    raise exception 'STOCK_BELOW_RESERVED';
  end if;

  update public.product_variants
    set stock_available = v_stock_after
    where id = p_variant_id;

  insert into public.inventory_movements (
    variant_id, delta, reason, reference_type, reference_id, note,
    stock_before, stock_after, created_by
  ) values (
    p_variant_id, p_delta, v_reason, 'manual', null, nullif(trim(p_note), ''),
    v_stock_before, v_stock_after, auth.uid()
  );

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, before, after)
  values (
    auth.uid(), 'inventory.adjusted', 'product_variant', p_variant_id::text,
    jsonb_build_object('stock_available', v_stock_before, 'stock_reserved', v_variant.stock_reserved),
    jsonb_build_object('stock_available', v_stock_after, 'delta', p_delta, 'reason', v_reason, 'note', nullif(trim(p_note), ''))
  );

  return jsonb_build_object(
    'variant_id', p_variant_id,
    'product_id', v_variant.product_id,
    'stock_before', v_stock_before,
    'stock_after', v_stock_after,
    'stock_reserved', v_variant.stock_reserved,
    'delta', p_delta,
    'reason', v_reason
  );
end;
$$;

revoke all on function public.admin_adjust_stock(uuid, integer, public.inventory_reason, text) from public;
revoke all on function public.admin_adjust_stock(uuid, integer, public.inventory_reason, text) from anon;
grant execute on function public.admin_adjust_stock(uuid, integer, public.inventory_reason, text) to authenticated;
