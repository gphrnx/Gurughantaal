import { NextResponse } from "next/server";
import { supabaseConfigured, razorpayConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { paymentVerifySchema } from "@/lib/validation/checkout";
import { createAdminClient } from "@/lib/supabase/public";
import { createAuthClient } from "@/lib/supabase/auth";
import { getOrderForAccess } from "@/lib/commerce/orders";
import { fetchRazorpayPayment, verifyPaymentSignature } from "@/lib/payments/razorpay";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";
import { processPendingLowStockAlerts } from "@/lib/notifications/inventory-alerts";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured || !razorpayConfigured) {
    return jsonError("Payment verification is not configured in this environment.", 503);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 16 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  const parsed = paymentVerifySchema.safeParse(body);
  if (!parsed.success) return jsonError("Invalid payment verification request.", 422);

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`verify:ip:${ip}`),
    scope: "payment_verify",
    limit: 30,
    windowSeconds: 600,
  });
  if (!limit.allowed) return jsonError("Too many verification attempts. Please wait.", 429);

  const auth = await createAuthClient();
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  // Verify ownership before touching the payment provider.
  const access = await getOrderForAccess({
    orderNumber: parsed.data.orderNumber,
    token: parsed.data.accessToken,
    userId: user?.id,
  });
  if (!access.order) return jsonError("Order not found or access denied.", 404);
  const order = access.order;

  const admin = createAdminClient();
  const { data: payment } = await admin
    .from("payments")
    .select("id, provider_order_id, amount_paise, currency, status")
    .eq("order_id", order.id)
    .eq("provider_order_id", parsed.data.razorpayOrderId)
    .maybeSingle();

  if (!payment || !payment.provider_order_id) {
    return jsonError("Payment reference not found for this order.", 404);
  }

  if (order.payment_status === "paid" || payment.status === "paid") {
    const confirmed = order.fulfilment_status !== "cancelled" && !order.reconciliation_required;
    return jsonOk({
      orderNumber: order.order_number,
      status: "paid",
      confirmed,
      reconciliationRequired: Boolean(order.reconciliation_required),
      alreadyVerified: true,
    });
  }

  // Always verify signature against the persisted provider_order_id.
  if (
    !verifyPaymentSignature({
      orderId: payment.provider_order_id,
      paymentId: parsed.data.razorpayPaymentId,
      signature: parsed.data.razorpaySignature,
    })
  ) {
    console.warn("[payments/verify] Signature mismatch", { orderNumber: order.order_number });
    return jsonError("Payment signature verification failed.", 400);
  }

  let providerPayment;
  try {
    providerPayment = await fetchRazorpayPayment(parsed.data.razorpayPaymentId);
  } catch (error) {
    console.error("[payments/verify] Provider lookup failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return jsonError(
      "Payment status is temporarily unavailable. Please wait a moment and check your order rather than paying again.",
      503,
      { code: "PROVIDER_LOOKUP_UNAVAILABLE" },
    );
  }

  if (providerPayment.order_id !== payment.provider_order_id) {
    console.warn("[payments/verify] Provider order mismatch", {
      orderNumber: order.order_number,
      expectedOrderId: payment.provider_order_id,
      actualOrderId: providerPayment.order_id,
    });
    return jsonError("The payment reference does not match this order.", 409, {
      code: "PROVIDER_ORDER_MISMATCH",
    });
  }

  const captured =
    providerPayment.status === "captured" || providerPayment.captured === true;

  if (!captured) {
    if (providerPayment.status === "authorized") {
      await Promise.resolve(
        admin.rpc("record_payment_signature_verified", {
          p_provider_order_id: payment.provider_order_id,
          p_provider_payment_id: providerPayment.id,
        }),
      ).catch(() => {});
      await admin.rpc("record_payment_authorized", {
        p_provider_order_id: payment.provider_order_id,
        p_provider_payment_id: providerPayment.id,
        p_method: providerPayment.method || null,
        p_payload: {
          id: providerPayment.id,
          status: providerPayment.status,
          method: providerPayment.method,
          amount: providerPayment.amount,
          currency: providerPayment.currency,
        },
      });
      void sendOrderEventEmail({
        admin,
        orderId: order.id,
        eventKey: `payment_pending:${payment.provider_order_id}`,
        template: "payment_pending",
        extra: { accessToken: parsed.data.accessToken },
      }).catch(() => {});
      return jsonOk(
        {
          orderNumber: order.order_number,
          status: "pending_verification",
          confirmed: false,
          message:
            "Your payment has been authorized and is awaiting confirmation. Please do not pay again.",
        },
        202,
      );
    }

    if (providerPayment.status === "failed") {
      void sendOrderEventEmail({
        admin,
        orderId: order.id,
        eventKey: `payment_failure:${payment.provider_order_id}:${providerPayment.id}`,
        template: "payment_failure",
        extra: { accessToken: parsed.data.accessToken },
      }).catch(() => {});
      return jsonError(
        "The payment attempt was unsuccessful. No charge was captured.",
        409,
        { code: "PAYMENT_FAILED", status: "failed" },
      );
    }

    return jsonError(
      "Your payment is still being processed by the provider. Please check your order status shortly.",
      409,
      { code: "PAYMENT_NOT_CAPTURED", status: "pending_verification" },
    );
  }

  const { data: captureResult, error: captureError } = await admin.rpc("mark_payment_captured", {
    p_provider_order_id: payment.provider_order_id,
    p_provider_payment_id: providerPayment.id,
    p_amount_paise: providerPayment.amount,
    p_method: providerPayment.method || null,
    p_payload: {
      id: providerPayment.id,
      status: providerPayment.status,
      method: providerPayment.method,
      amount: providerPayment.amount,
      currency: providerPayment.currency,
      captured: providerPayment.captured,
    },
    p_currency: providerPayment.currency || "INR",
  });

  if (captureError) {
    console.error("[payments/verify] Capture processing failed", { code: captureError.code });
    return jsonError(
      "Payment was received but the order could not be confirmed. Please contact support with your order number.",
      500,
    );
  }

  await Promise.resolve(
    admin.rpc("record_payment_signature_verified", {
      p_provider_order_id: payment.provider_order_id,
      p_provider_payment_id: providerPayment.id,
    }),
  ).catch(() => {});

  void processPendingLowStockAlerts().catch(() => {});

  const result = captureResult as {
    already_processed?: boolean;
    confirmed?: boolean;
    reconciliation_required?: boolean;
    reason?: string;
  } | null;

  if (result?.reconciliation_required || !result?.confirmed) {
    return jsonOk({
      orderNumber: order.order_number,
      status: "paid",
      confirmed: false,
      reconciliationRequired: true,
      alreadyVerified: Boolean(result?.already_processed),
      message:
        "Your payment was received, but this order requires manual review before confirmation. Our team has been notified and will follow up or issue a refund.",
    });
  }

  if (!result?.already_processed) {
    void sendOrderEventEmail({
      admin,
      orderId: order.id,
      eventKey: `order_confirmation:${order.id}`,
      template: "order_confirmation",
      extra: { accessToken: parsed.data.accessToken },
    }).catch((error) => {
      console.error("[payments/verify] Confirmation email failed", {
        message: error instanceof Error ? error.message : "unknown",
      });
    });
  }

  return jsonOk({
    orderNumber: order.order_number,
    status: "paid",
    confirmed: true,
    reconciliationRequired: false,
    alreadyVerified: Boolean(result?.already_processed),
  });
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
