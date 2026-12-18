import { NextResponse } from "next/server";
import { supabaseConfigured, razorpayConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { checkoutSchema } from "@/lib/validation/checkout";
import { createAdminClient } from "@/lib/supabase/public";
import { createAuthClient } from "@/lib/supabase/auth";
import { createGuestAccessToken, hashGuestAccessToken } from "@/lib/commerce/orders";
import { CommerceError, commerceErrorMessage } from "@/lib/commerce/quote";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  clientIpFromHeaders,
  hashRateLimitKey,
  isSameOrigin,
} from "@/lib/security";
import { publicRazorpayKeyId } from "@/lib/payments/razorpay";
import { initiateOrderPayment } from "@/lib/payments/initiation";
import { confirmCodOrder } from "@/lib/payments/cod";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";

export const runtime = "nodejs";

const GUEST_SESSION_COOKIE = "vg_guest_session";

type CreateOrderResult = {
  order_id: string;
  order_number: string;
  total_paise: number;
  reservation_expires_at: string;
  reused: boolean;
};

function readCookie(request: Request, name: string): string | null {
  const raw = request.headers.get("cookie");
  if (!raw) return null;
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name && rest.length > 0) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) {
    return jsonError(
      "The store is in preview mode. Orders cannot be placed until the catalogue and database are configured.",
      503,
    );
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 64 * 1024);
  } catch (error) {
    if (error instanceof Error && error.message === "REQUEST_TOO_LARGE") {
      return jsonError("Request is too large.", 413);
    }
    return jsonError("Invalid request format.", 415);
  }

  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the checkout form and try again.", 422, {
      fields: parsed.error.flatten().fieldErrors,
    });
  }

  if (parsed.data.paymentMethod === "razorpay" && !razorpayConfigured) {
    return jsonError(
      "Online payments are not enabled yet. Please choose Cash on Delivery or try again later.",
      503,
    );
  }

  const ip = clientIpFromHeaders(request.headers);
  const ipHash = hashRateLimitKey(`checkout:ip:${ip}`);
  const emailHash = hashRateLimitKey(`checkout:email:${parsed.data.customerEmail}`);
  const [ipLimit, emailLimit] = await Promise.all([
    consumeRateLimit({ key: ipHash, scope: "checkout_ip", limit: 10, windowSeconds: 600 }),
    consumeRateLimit({ key: emailHash, scope: "checkout_email", limit: 6, windowSeconds: 3600 }),
  ]);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    return jsonError("Too many checkout attempts. Please wait a few minutes and try again.", 429);
  }

  const auth = await createAuthClient();
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  const cookieGuestSession = readCookie(request, GUEST_SESSION_COOKIE);
  const rawGuestSession =
    !user
      ? parsed.data.guestSessionId?.trim() || cookieGuestSession || createGuestAccessToken()
      : null;
  const guestSessionHash = rawGuestSession ? hashGuestAccessToken(rawGuestSession) : null;

  const accessToken = createGuestAccessToken();
  const guestTokenHash = hashGuestAccessToken(accessToken);
  const admin = createAdminClient();

  let created: CreateOrderResult;
  try {
    const { data, error } = await admin.rpc("create_order", {
      p_idempotency_key: parsed.data.idempotencyKey,
      p_user_id: user?.id ?? null,
      p_guest_token_hash: guestTokenHash,
      p_customer: {
        name: parsed.data.customerName,
        email: parsed.data.customerEmail,
        phone: parsed.data.customerPhone,
        note: parsed.data.note || "",
      },
      p_address: parsed.data.address,
      p_items: parsed.data.items,
      p_coupon_code: parsed.data.couponCode || null,
      p_expected_total_paise: parsed.data.expectedTotalPaise ?? null,
      p_guest_session_hash: guestSessionHash,
      p_billing_address:
        parsed.data.billingSameAsShipping === false ? parsed.data.billingAddress ?? null : null,
    });

    if (error) {
      const parts = error.message.split(":");
      const code = parts[0]?.trim() || "CHECKOUT_FAILED";
      console.error("[checkout] create_order failed", { code });
      if (code === "QUOTE_CHANGED") {
        const currentTotal = Number.parseInt(parts[2] ?? "", 10);
        return jsonError(commerceErrorMessage(code), 409, {
          code,
          currentTotalPaise: Number.isFinite(currentTotal) ? currentTotal : undefined,
        });
      }
      if (code === "IDEMPOTENCY_ACTOR_MISMATCH") {
        return jsonError(commerceErrorMessage(code), 403, { code });
      }
      if (code === "IDEMPOTENCY_CONFLICT") {
        return jsonError(commerceErrorMessage(code), 409, { code });
      }
      if (code === "INSUFFICIENT_STOCK" || code === "VARIANT_UNAVAILABLE") {
        return jsonError(commerceErrorMessage(code), 409, { code });
      }
      if (code === "SHIPPING_NOT_SERVICEABLE") {
        const detail = parts.slice(1).join(":").trim();
        return jsonError(detail || commerceErrorMessage(code), 422, { code });
      }
      if (code === "SHIPPING_MIN_ORDER_NOT_MET") {
        const minPaise = Number.parseInt(parts[1] ?? "", 10);
        const msg = Number.isFinite(minPaise) && minPaise > 0
          ? `Minimum order value for this delivery zone is ₹${(minPaise / 100).toFixed(minPaise % 100 === 0 ? 0 : 2)}.`
          : commerceErrorMessage(code);
        return jsonError(msg, 422, { code });
      }
      if (code.startsWith("COUPON_") || code === "INVALID_ADDRESS" || code === "INVALID_BILLING_ADDRESS") {
        return jsonError(commerceErrorMessage(code), 422, { code });
      }
      return jsonError(commerceErrorMessage(code), 409, { code });
    }
    created = data as CreateOrderResult;
  } catch (error) {
    if (error instanceof CommerceError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("[checkout] Unexpected order creation failure", error);
    return jsonError("We could not create your order. Please try again.", 500);
  }

  if (!created?.order_id || !created.order_number) {
    return jsonError("We could not create your order. Please try again.", 500);
  }

  // Verify ownership before re-issuing a guest token on idempotent retry.
  if (created.reused) {
    const { data: existingOrder } = await admin
      .from("orders")
      .select("id, user_id, guest_session_hash, payment_status, fulfilment_status, total_paise")
      .eq("id", created.order_id)
      .maybeSingle();

    const actorMatches = user
      ? existingOrder?.user_id === user.id
      : existingOrder?.user_id === null &&
        Boolean(guestSessionHash) &&
        existingOrder?.guest_session_hash === guestSessionHash;

    if (!existingOrder || !actorMatches) {
      return jsonError(commerceErrorMessage("IDEMPOTENCY_ACTOR_MISMATCH"), 403, {
        code: "IDEMPOTENCY_ACTOR_MISMATCH",
      });
    }

    if (existingOrder.payment_status === "paid") {
      return jsonError(
        "This order has already been paid. Please check your email or contact support.",
        409,
        { code: "ORDER_ALREADY_PAID", orderNumber: created.order_number },
      );
    }
    if (existingOrder.fulfilment_status === "cancelled") {
      return jsonError("This checkout session has expired. Please start a new order.", 409, {
        code: "ORDER_EXPIRED",
      });
    }

    await admin
      .from("orders")
      .update({ guest_access_token_hash: guestTokenHash })
      .eq("id", created.order_id);
  }

  if (parsed.data.paymentMethod === "cod") {
    const codResult = await confirmCodOrder({
      admin,
      orderId: created.order_id,
      orderNumber: created.order_number,
    });

    if (!codResult.alreadyConfirmed) {
      void sendOrderEventEmail({
        admin,
        orderId: created.order_id,
        eventKey: `order_confirmation:${created.order_id}`,
        template: "order_confirmation",
        extra: { accessToken },
      }).catch((error) => {
        console.error("[checkout/cod] Confirmation email failed", {
          message: error instanceof Error ? error.message : "unknown",
        });
      });
    }

    const codResponse = jsonOk(
      {
        paymentMethod: "cod" as const,
        orderNumber: created.order_number,
        accessToken,
        amountPaise: created.total_paise,
        reused: created.reused,
      },
      created.reused ? 200 : 201,
    );

    if (rawGuestSession && !cookieGuestSession) {
      codResponse.cookies.set(GUEST_SESSION_COOKIE, rawGuestSession, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
    }

    return codResponse;
  }

  const initiation = await initiateOrderPayment({
    admin,
    orderId: created.order_id,
    idempotencyKey: `${parsed.data.idempotencyKey}:payment`,
  });

  if (!initiation.ok) {
    if (initiation.canCancelUnpaidOrder && !created.reused) {
      await admin.rpc("cancel_unpaid_order", {
        p_order_id: created.order_id,
        p_reason: "Payment provider order could not be created.",
      });
    }
    return jsonError(initiation.message, initiation.status, {
      code: initiation.code,
      orderNumber: created.order_number,
    });
  }

  const response = jsonOk(
    {
      paymentMethod: "razorpay" as const,
      orderNumber: created.order_number,
      accessToken,
      amountPaise: initiation.amountPaise,
      razorpayOrderId: initiation.providerOrderId,
      keyId: publicRazorpayKeyId(),
      reservationExpiresAt: created.reservation_expires_at,
      reused: created.reused,
      prefill: {
        name: parsed.data.customerName,
        email: parsed.data.customerEmail,
        contact: parsed.data.customerPhone,
      },
    },
    created.reused ? 200 : 201,
  );

  if (rawGuestSession && !cookieGuestSession) {
    response.cookies.set(GUEST_SESSION_COOKIE, rawGuestSession, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
  }

  return response;
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
