import { supabaseConfigured, razorpayConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { createAuthClient } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { getOrderForAccess } from "@/lib/commerce/orders";
import { publicRazorpayKeyId } from "@/lib/payments/razorpay";
import { initiateOrderPayment } from "@/lib/payments/initiation";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured || !razorpayConfigured) {
    return jsonError("Online payments are not enabled in this environment.", 503);
  }

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`rzp_order:ip:${ip}`),
    scope: "payment_initiation",
    limit: 15,
    windowSeconds: 300,
  });
  if (!limit.allowed) {
    return jsonError("Too many payment attempts. Please wait a few minutes.", 429);
  }

  let body: { orderNumber?: string; accessToken?: string };
  try {
    body = (await readJsonLimited(request, 8 * 1024)) as typeof body;
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  if (!body.orderNumber) return jsonError("Order number is required.", 422);

  const auth = await createAuthClient();
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  const access = await getOrderForAccess({
    orderNumber: body.orderNumber,
    token: body.accessToken,
    userId: user?.id,
  });
  if (!access.order) return jsonError("Order not found or access denied.", 404);

  const order = access.order;
  const admin = createAdminClient();
  const initiation = await initiateOrderPayment({
    admin,
    orderId: order.id,
    idempotencyKey: `retry:${order.order_number}:${Date.now()}`,
  });

  if (!initiation.ok) {
    return jsonError(initiation.message, initiation.status, {
      code: initiation.code,
      orderNumber: order.order_number,
    });
  }

  return jsonOk({
    orderNumber: order.order_number,
    amountPaise: initiation.amountPaise,
    razorpayOrderId: initiation.providerOrderId,
    keyId: publicRazorpayKeyId(),
    prefill: {
      name: order.customer_name,
      email: order.email,
      contact: order.phone,
    },
  });
}
