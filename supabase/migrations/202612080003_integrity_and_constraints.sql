-- Phase 1.3: Referential integrity, safe deletion, shipment cardinality, and payment/refund constraints
-- Non-destructive, incremental migration using staged NOT VALID + VALIDATE CONSTRAINT where supported.
-- Locking note: ALTER TABLE ... ADD CONSTRAINT ... NOT VALID takes a SHARE ROW EXCLUSIVE lock
-- briefly; VALIDATE CONSTRAINT takes SHARE UPDATE EXCLUSIVE (allows reads and writes).
-- Adding a UNIQUE constraint (shipments_order_id_unique) takes ACCESS EXCLUSIVE while building
-- the unique index.

-- 1. Precondition checks on existing data
do $$
declare
  v_orphaned_coupons integer;
  v_duplicate_shipments integer;
begin
  select count(*) into v_orphaned_coupons
  from public.orders o
  where o.coupon_id is not null
    and not exists (select 1 from public.coupons c where c.id = o.coupon_id);

  if v_orphaned_coupons > 0 then
    raise exception 'PRECONDITION_FAILED: % orders reference non-existent coupon_id', v_orphaned_coupons;
  end if;

  select count(*) into v_duplicate_shipments
  from (
    select order_id
    from public.shipments
    group by order_id
    having count(*) > 1
  ) dup;

  if v_duplicate_shipments > 0 then
    raise exception 'PRECONDITION_FAILED: % orders have multiple shipment rows', v_duplicate_shipments;
  end if;
end;
$$;

-- 2. Foreign key on orders.coupon_id (preserves historical coupon_code text if coupon deleted)
alter table public.orders
  add constraint orders_coupon_id_fkey
  foreign key (coupon_id) references public.coupons(id) on delete set null
  not valid;

alter table public.orders
  validate constraint orders_coupon_id_fkey;

-- 3. Prevent unsafe cascading deletes on stock_reservations and coupon_redemptions
alter table public.stock_reservations
  drop constraint if exists stock_reservations_order_id_fkey;

alter table public.stock_reservations
  add constraint stock_reservations_order_id_fkey
  foreign key (order_id) references public.orders(id) on delete restrict
  not valid;

alter table public.stock_reservations
  validate constraint stock_reservations_order_id_fkey;

alter table public.coupon_redemptions
  drop constraint if exists coupon_redemptions_order_id_fkey;

alter table public.coupon_redemptions
  add constraint coupon_redemptions_order_id_fkey
  foreign key (order_id) references public.orders(id) on delete restrict
  not valid;

alter table public.coupon_redemptions
  validate constraint coupon_redemptions_order_id_fkey;

-- 4. Shipment cardinality: enforce 1:1 order-to-shipment for MVP
alter table public.shipments
  add constraint shipments_order_id_unique unique (order_id);

alter table public.shipments
  add constraint shipments_delivery_window_check
  check (
    estimated_delivery_from is null
    or estimated_delivery_to is null
    or estimated_delivery_to >= estimated_delivery_from
  )
  not valid;

alter table public.shipments
  validate constraint shipments_delivery_window_check;

-- 5. Payment-state consistency constraints (allows multiple payment attempts per order)
alter table public.payments
  add constraint payments_captured_consistency
  check (
    status not in ('paid', 'partially_refunded', 'refunded')
    or (captured = true and captured_at is not null)
  )
  not valid;

alter table public.payments
  validate constraint payments_captured_consistency;

alter table public.payments
  add constraint payments_provider_payment_required_when_paid
  check (
    status not in ('paid', 'partially_refunded', 'refunded')
    or provider_payment_id is not null
  )
  not valid;

alter table public.payments
  validate constraint payments_provider_payment_required_when_paid;

alter table public.payments
  add constraint payments_failed_at_consistency
  check (status <> 'failed' or failed_at is not null)
  not valid;

alter table public.payments
  validate constraint payments_failed_at_consistency;

-- 6. Order item tax rate bounds
alter table public.order_items
  add constraint order_items_tax_rate_bounds
  check (tax_rate_bps between 0 and 5000)
  not valid;

alter table public.order_items
  validate constraint order_items_tax_rate_bounds;

-- 7. Refund row-level consistency (cross-row sum limits deferred to Phase 2/5 locked RPCs)
alter table public.refunds
  add constraint refunds_processed_at_consistency
  check (status <> 'processed' or processed_at is not null)
  not valid;

alter table public.refunds
  validate constraint refunds_processed_at_consistency;
