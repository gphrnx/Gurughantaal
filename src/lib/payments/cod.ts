import type { SupabaseClient } from "@supabase/supabase-js";

export async function confirmCodOrder({
  admin,
  orderId,
  orderNumber,
}: {
  admin: SupabaseClient;
  orderId: string;
  orderNumber: string;
}): Promise<{ alreadyConfirmed: boolean }> {
  const { data: rpcData, error: rpcError } = await admin.rpc("confirm_cod_order", {
    p_order_id: orderId,
  });

  if (!rpcError) {
    const parsed = rpcData as { already_confirmed?: boolean } | null;
    return { alreadyConfirmed: Boolean(parsed?.already_confirmed) };
  }

  // Fallback if migration has not been applied yet: perform atomic-ordered updates via service_role.
  const nowIso = new Date().toISOString();
  const { data: existingOrder } = await admin
    .from("orders")
    .select("id, payment_method, fulfilment_status")
    .eq("id", orderId)
    .maybeSingle();

  if (
    existingOrder?.payment_method === "cod" &&
    existingOrder.fulfilment_status !== "pending_confirmation"
  ) {
    return { alreadyConfirmed: true };
  }

  await admin
    .from("orders")
    .update({
      payment_method: "cod",
      fulfilment_status: "confirmed",
      confirmed_at: nowIso,
      reservation_expires_at: null,
      updated_at: nowIso,
    })
    .eq("id", orderId);

  const { data: reservations } = await admin
    .from("stock_reservations")
    .select("id, variant_id, quantity")
    .eq("order_id", orderId)
    .eq("status", "active");

  for (const res of reservations ?? []) {
    const { data: variant } = await admin
      .from("product_variants")
      .select("id, stock_available, stock_reserved")
      .eq("id", res.variant_id)
      .maybeSingle();

    if (variant) {
      const availAfter = Math.max(0, Number(variant.stock_available) - Number(res.quantity));
      const resAfter = Math.max(0, Number(variant.stock_reserved) - Number(res.quantity));

      await admin
        .from("product_variants")
        .update({ stock_available: availAfter, stock_reserved: resAfter })
        .eq("id", variant.id);

      await admin.from("inventory_movements").insert({
        variant_id: variant.id,
        delta: -Number(res.quantity),
        reason: "sale",
        reference_type: "order",
        reference_id: orderId,
        note: `Cash on Delivery order confirmed ${orderNumber}`,
        stock_before: Number(variant.stock_available),
        stock_after: availAfter,
        stock_reserved_before: Number(variant.stock_reserved),
        stock_reserved_after: resAfter,
      });
    }

    await admin
      .from("stock_reservations")
      .update({ status: "consumed", consumed_at: nowIso })
      .eq("id", res.id);
  }

  await admin
    .from("coupon_redemptions")
    .update({ status: "consumed", consumed_at: nowIso })
    .eq("order_id", orderId)
    .eq("status", "reserved");

  await admin.from("order_status_history").insert({
    order_id: orderId,
    to_payment_status: "pending",
    to_fulfilment_status: "confirmed",
    note: "Cash on Delivery order confirmed",
  });

  return { alreadyConfirmed: false };
}
