import { supabaseConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { trackOrderSchema } from "@/lib/validation/checkout";
import { createAdminClient } from "@/lib/supabase/public";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) {
    return jsonError("Order tracking is not available until the store is configured.", 503);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 8 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  const parsed = trackOrderSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Enter a valid order number and email address.", 422);
  }

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`track:ip:${ip}`),
    scope: "order_tracking",
    limit: 12,
    windowSeconds: 900,
  });
  if (!limit.allowed) {
    return jsonError("Too many tracking attempts. Please wait a few minutes.", 429);
  }

  const admin = createAdminClient();
  const { data: order } = await admin
    .from("orders")
    .select(
      `order_number, placed_at, payment_status, fulfilment_status, total_paise, email,
       order_items(quantity),
       shipments(courier_name, tracking_number, tracking_url, status, estimated_delivery_from,
         estimated_delivery_to, shipped_at, delivered_at)`,
    )
    .eq("order_number", parsed.data.orderNumber.trim().toUpperCase())
    .maybeSingle();

  if (!order || String(order.email).toLowerCase() !== parsed.data.email) {
    return jsonError(
      "No order matched those details. Please check the order number and email address.",
      404,
    );
  }

  const shipment = (order.shipments ?? [])[0] ?? null;
  const itemCount = (order.order_items ?? []).reduce(
    (sum: number, item: { quantity: number }) => sum + item.quantity,
    0,
  );

  return jsonOk({
    order: {
      orderNumber: order.order_number,
      placedAt: order.placed_at,
      paymentStatus: order.payment_status,
      fulfilmentStatus: order.fulfilment_status,
      totalPaise: order.total_paise,
      itemCount,
      shipment: shipment
        ? {
            courierName: shipment.courier_name,
            trackingNumber: shipment.tracking_number,
            trackingUrl: shipment.tracking_url,
            status: shipment.status,
            estimatedDeliveryFrom: shipment.estimated_delivery_from,
            estimatedDeliveryTo: shipment.estimated_delivery_to,
            shippedAt: shipment.shipped_at,
            deliveredAt: shipment.delivered_at,
          }
        : null,
    },
  });
}
