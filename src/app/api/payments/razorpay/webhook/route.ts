import { NextResponse } from "next/server";
import { supabaseConfigured, razorpayConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import { verifyWebhookSignature } from "@/lib/payments/razorpay";
import {
  processRazorpayWebhookEvent,
  type RazorpayEventPayload,
} from "@/lib/payments/webhook-processor";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!supabaseConfigured || !razorpayConfigured) {
    return NextResponse.json({ ok: false, message: "Not configured." }, { status: 503 });
  }

  const signature = request.headers.get("x-razorpay-signature");
  const rawBody = await request.text();
  if (rawBody.length > 512 * 1024) {
    return NextResponse.json({ ok: false, message: "Payload too large." }, { status: 413 });
  }

  if (!verifyWebhookSignature(rawBody, signature)) {
    console.warn("[razorpay/webhook] Invalid signature");
    return NextResponse.json({ ok: false, message: "Invalid signature." }, { status: 400 });
  }

  let event: RazorpayEventPayload;
  try {
    event = JSON.parse(rawBody) as RazorpayEventPayload;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid JSON." }, { status: 400 });
  }

  if (!event || typeof event !== "object" || typeof event.event !== "string") {
    return NextResponse.json({ ok: false, message: "Invalid event structure." }, { status: 400 });
  }

  const eventType = event.event;
  const paymentEntity = event.payload?.payment?.entity;
  const refundEntity = event.payload?.refund?.entity;
  const providerPaymentId = paymentEntity?.id
    ? String(paymentEntity.id)
    : refundEntity?.payment_id
      ? String(refundEntity.payment_id)
      : null;
  const providerOrderId = paymentEntity?.order_id
    ? String(paymentEntity.order_id)
    : event.payload?.order?.entity?.id
      ? String(event.payload.order.entity.id)
      : null;
  const eventId =
    request.headers.get("x-razorpay-event-id") ||
    `${eventType}:${providerPaymentId || providerOrderId || "unknown"}:${event.created_at || "0"}`;

  const admin = createAdminClient();
  const { data: claimData, error: claimError } = await admin.rpc("claim_webhook_event", {
    p_provider: "razorpay",
    p_event_id: eventId,
    p_event_type: eventType,
    p_provider_order_id: providerOrderId,
    p_provider_payment_id: providerPaymentId,
    p_payload: {
      event: eventType,
      created_at: event.created_at ?? null,
      payload: {
        payment: paymentEntity
          ? {
              entity: {
                id: paymentEntity.id ?? null,
                order_id: paymentEntity.order_id ?? null,
                amount: paymentEntity.amount ?? null,
                currency: paymentEntity.currency ?? null,
                status: paymentEntity.status ?? null,
                method: paymentEntity.method ?? null,
                error_description: paymentEntity.error_description ?? null,
              },
            }
          : undefined,
        order: event.payload?.order?.entity
          ? { entity: { id: event.payload.order.entity.id ?? null } }
          : undefined,
        refund: event.payload?.refund?.entity
          ? {
              entity: {
                id: event.payload.refund.entity.id ?? null,
                payment_id: event.payload.refund.entity.payment_id ?? null,
                amount: event.payload.refund.entity.amount ?? null,
              },
            }
          : undefined,
      },
    },
    p_signature_verified: true,
  });

  if (claimError) {
    console.error("[razorpay/webhook] Could not claim event", { code: claimError.code });
    return NextResponse.json({ ok: false, message: "Could not persist event." }, { status: 500 });
  }

  const claim = claimData as { claimed?: boolean; duplicate?: boolean; status?: string } | null;
  if (!claim?.claimed) {
    return NextResponse.json({ ok: true, duplicate: true, status: claim?.status ?? "processed" });
  }

  try {
    const outcome = await processRazorpayWebhookEvent(admin, event);
    await admin.rpc("complete_webhook_event", {
      p_provider: "razorpay",
      p_event_id: eventId,
      p_status: outcome.status,
      p_error_message: null,
    });
    return NextResponse.json({ ok: true, status: outcome.status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    console.error("[razorpay/webhook] Processing failed", {
      eventType,
      message,
    });
    await admin.rpc("complete_webhook_event", {
      p_provider: "razorpay",
      p_event_id: eventId,
      p_status: "failed",
      p_error_message: message.slice(0, 500),
    });
    // Non-2xx instructs Razorpay to retry delivery.
    return NextResponse.json({ ok: false, message: "Processing failed." }, { status: 500 });
  }
}
