import "server-only";
import { createAdminClient } from "@/lib/supabase/public";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";
import { processPendingLowStockAlerts } from "@/lib/notifications/inventory-alerts";

type AdminClient = ReturnType<typeof createAdminClient>;

export type RazorpayEventPayload = {
  event?: string;
  created_at?: number;
  payload?: {
    payment?: { entity?: Record<string, unknown> };
    order?: { entity?: Record<string, unknown> };
    refund?: { entity?: Record<string, unknown> };
  };
};

export type WebhookProcessOutcome = {
  status: "processed" | "ignored";
  reconciliationRequired?: boolean;
};

export async function processRazorpayWebhookEvent(
  admin: AdminClient,
  event: RazorpayEventPayload,
): Promise<WebhookProcessOutcome> {
  const eventType = event.event || "unknown";
  const paymentEntity = event.payload?.payment?.entity;
  const refundEntity = event.payload?.refund?.entity;
  const providerPaymentId = paymentEntity?.id ? String(paymentEntity.id) : null;
  const providerOrderId = paymentEntity?.order_id
    ? String(paymentEntity.order_id)
    : event.payload?.order?.entity?.id
      ? String(event.payload.order.entity.id)
      : null;

  if (eventType === "payment.authorized" && providerOrderId && providerPaymentId) {
    const method = paymentEntity?.method ? String(paymentEntity.method) : null;
    const { error } = await admin.rpc("record_payment_authorized", {
      p_provider_order_id: providerOrderId,
      p_provider_payment_id: providerPaymentId,
      p_method: method,
      p_payload: paymentEntity ?? {},
    });
    if (error) throw new Error(`record_payment_authorized: ${error.message}`);
    return { status: "processed" };
  }

  if ((eventType === "payment.captured" || eventType === "order.paid") && providerOrderId) {
    const { data: payment, error: lookupError } = await admin
      .from("payments")
      .select("id, order_id, amount_paise, provider_payment_id")
      .eq("provider_order_id", providerOrderId)
      .maybeSingle();

    if (lookupError) throw new Error(`payment_lookup: ${lookupError.message}`);
    if (!payment) {
      // Do not silently acknowledge a capture if the local payment record is not yet present.
      throw new Error(`PAYMENT_NOT_FOUND:${providerOrderId}`);
    }

    const amount = Number(paymentEntity?.amount ?? payment.amount_paise);
    const currency = paymentEntity?.currency ? String(paymentEntity.currency) : "INR";
    const method = paymentEntity?.method ? String(paymentEntity.method) : null;
    const paymentId = providerPaymentId || payment.provider_payment_id;
    if (!paymentId) {
      throw new Error(`MISSING_PROVIDER_PAYMENT_ID:${providerOrderId}`);
    }

    const { data: captureData, error } = await admin.rpc("mark_payment_captured", {
      p_provider_order_id: providerOrderId,
      p_provider_payment_id: paymentId,
      p_amount_paise: amount,
      p_method: method,
      p_payload: {
        event: eventType,
        payment_id: paymentId,
        order_id: providerOrderId,
        amount,
        currency,
        method,
      },
      p_currency: currency,
    });
    if (error) throw new Error(`mark_payment_captured: ${error.message}`);

    const captureResult = captureData as {
      already_processed?: boolean;
      confirmed?: boolean;
      reconciliation_required?: boolean;
      reason?: string;
    } | null;

    if (captureResult?.reconciliation_required) {
      console.warn("[razorpay/webhook] Payment captured with reconciliation required", {
        providerOrderId,
        reason: captureResult.reason ?? "unexpected_capture",
      });
    } else if (captureResult?.confirmed && payment.order_id) {
      void sendOrderEventEmail({
        admin,
        orderId: payment.order_id,
        eventKey: `order_confirmation:${payment.order_id}`,
        template: "order_confirmation",
      }).catch(() => {});
    }

    void processPendingLowStockAlerts().catch(() => {});

    return {
      status: "processed",
      reconciliationRequired: Boolean(captureResult?.reconciliation_required),
    };
  }

  if (eventType === "payment.failed" && providerOrderId) {
    const reason = paymentEntity?.error_description
      ? String(paymentEntity.error_description)
      : "Payment failed at provider";
    const { data: failResult, error } = await admin.rpc("mark_payment_failed", {
      p_provider_order_id: providerOrderId,
      p_reason: reason,
    });
    if (error) throw new Error(`mark_payment_failed: ${error.message}`);
    const parsedFail = failResult as { already_paid?: boolean } | null;
    void processPendingLowStockAlerts().catch(() => {});
    if (!parsedFail?.already_paid) {
      const { data: failedPayment } = await admin
        .from("payments")
        .select("order_id")
        .eq("provider_order_id", providerOrderId)
        .maybeSingle();
      if (failedPayment?.order_id) {
        void sendOrderEventEmail({
          admin,
          orderId: failedPayment.order_id,
          eventKey: `payment_failure:${providerOrderId}`,
          template: "payment_failure",
          extra: { failureReason: reason },
        }).catch(() => {});
      }
    }
    return { status: "processed" };
  }

  if (
    (eventType === "refund.processed" ||
      eventType === "refund.failed" ||
      eventType === "refund.created") &&
    refundEntity
  ) {
    const refundPaymentId = refundEntity.payment_id ? String(refundEntity.payment_id) : null;
    const refundId = refundEntity.id ? String(refundEntity.id) : null;
    const refundAmount = Number(refundEntity.amount ?? 0);
    if (!refundPaymentId || !refundId || refundAmount <= 0) {
      return { status: "ignored" };
    }
    const eventStatus =
      eventType === "refund.failed"
        ? "failed"
        : eventType === "refund.created"
          ? "created"
          : "processed";
    const { data: refundData, error } = await admin.rpc("process_refund_webhook", {
      p_provider_payment_id: refundPaymentId,
      p_provider_refund_id: refundId,
      p_amount_paise: refundAmount,
      p_payload: refundEntity,
      p_event_status: eventStatus,
    });
    if (error) throw new Error(`process_refund_webhook: ${error.message}`);
    const refundResult = refundData as {
      reconciliation_required?: boolean;
      order_id?: string;
    } | null;
    if (!refundResult?.reconciliation_required && (eventStatus === "created" || eventStatus === "processed")) {
      let targetOrderId = refundResult?.order_id ?? null;
      if (!targetOrderId && typeof admin.from === "function") {
        const { data: refundRow } = await admin
          .from("refunds")
          .select("order_id")
          .eq("provider_refund_id", refundId)
          .maybeSingle();
        targetOrderId = refundRow?.order_id ?? null;
      }
      if (targetOrderId) {
        const template = eventStatus === "processed" ? "refund_completed" : "refund_initiated";
        void sendOrderEventEmail({
          admin,
          orderId: targetOrderId,
          eventKey: `${template}:${refundId}`,
          template,
          extra: {
            refundAmountPaise: refundAmount,
            refundReference: refundId,
          },
        }).catch(() => {});
      }
    }
    return {
      status: "processed",
      reconciliationRequired: Boolean(refundResult?.reconciliation_required),
    };
  }

  return { status: "ignored" };
}
