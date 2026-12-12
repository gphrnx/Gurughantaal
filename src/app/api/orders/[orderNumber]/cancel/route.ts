import { z } from "zod";
import { supabaseConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { createAuthClient } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { getOrderForAccess } from "@/lib/commerce/orders";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const cancelRequestSchema = z.object({
  token: z.string().trim().max(256).optional(),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) {
    return jsonError("Order cancellation is unavailable until the store is configured.", 503);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 8 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  const parsed = cancelRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please provide a valid cancellation reason.", 422);
  }

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`order-cancel:ip:${ip}`),
    scope: "order_cancellation",
    limit: 12,
    windowSeconds: 900,
  });
  if (!limit.allowed) {
    return jsonError("Too many cancellation requests. Please wait a few minutes.", 429);
  }

  const { orderNumber } = await params;
  const auth = await createAuthClient();
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  const access = await getOrderForAccess({
    orderNumber: orderNumber.trim().toUpperCase(),
    token: parsed.data.token || null,
    userId: user?.id,
  });

  if (!access.order) {
    return jsonError("Order not found.", 404);
  }

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("request_order_cancellation", {
    p_order_id: access.order.id,
    p_reason: parsed.data.reason || null,
  });

  if (error) {
    if (error.message.includes("CANCELLATION_NOT_ALLOWED_AFTER_DISPATCH")) {
      return jsonError(
        "This order has already been dispatched. Please contact support for return assistance.",
        409,
      );
    }
    if (error.message.includes("ORDER_ALREADY_CLOSED")) {
      return jsonError("This order is already closed and cannot be cancelled.", 409);
    }
    return jsonError("Could not process your cancellation request. Please try again.", 500);
  }

  const result = (data ?? {}) as {
    action?: "cancelled" | "requested";
    already_cancelled?: boolean;
    already_requested?: boolean;
    requested_at?: string;
  };

  return jsonOk({
    action: result.action ?? "requested",
    alreadyCancelled: Boolean(result.already_cancelled),
    alreadyRequested: Boolean(result.already_requested),
    requestedAt: result.requested_at ?? null,
  });
}
