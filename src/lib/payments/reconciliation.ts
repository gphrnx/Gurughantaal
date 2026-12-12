import "server-only";
import { createAdminClient } from "@/lib/supabase/public";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";
import { processPendingLowStockAlerts } from "@/lib/notifications/inventory-alerts";
import {
  fetchRazorpayOrderPayments,
  fetchRazorpayOrdersByReceipt,
  fetchRazorpayPaymentRefunds,
} from "@/lib/payments/razorpay";
import {
  processRazorpayWebhookEvent,
  type RazorpayEventPayload,
} from "@/lib/payments/webhook-processor";

type ClaimedPayment = {
  payment_id: string;
  order_id: string;
  order_number: string;
  provider_order_id: string | null;
  amount_paise: number;
  currency: string;
  initiation_status: string;
  created_at: string;
};

type ClaimedEvent = {
  id: string;
  event_id: string;
  event_type: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  payload: RazorpayEventPayload;
  retry_count: number;
};

export type ReconciliationReport = {
  workerId: string;
  paymentsChecked: number;
  paymentsRecovered: number;
  paymentsCaptured: number;
  paymentsFlagged: number;
  refundsChecked: number;
  refundsFinalized: number;
  refundsFlagged: number;
  eventsRetried: number;
  eventsProcessed: number;
  eventsFailed: number;
};

type ClaimedRefund = {
  refund_id: string;
  order_id: string;
  order_number: string;
  payment_id: string;
  provider_payment_id: string | null;
  provider_refund_id: string | null;
  amount_paise: number;
  status: string;
  operation_state: string;
  idempotency_key: string | null;
  attempt_count: number;
};

export async function runPaymentReconciliation({
  workerId = `reconciler-${Date.now()}`,
  limit = 20,
  staleSeconds = 120,
}: {
  workerId?: string;
  limit?: number;
  staleSeconds?: number;
} = {}): Promise<ReconciliationReport> {
  const admin = createAdminClient();
  const report: ReconciliationReport = {
    workerId,
    paymentsChecked: 0,
    paymentsRecovered: 0,
    paymentsCaptured: 0,
    paymentsFlagged: 0,
    refundsChecked: 0,
    refundsFinalized: 0,
    refundsFlagged: 0,
    eventsRetried: 0,
    eventsProcessed: 0,
    eventsFailed: 0,
  };

  const { data, error } = await admin.rpc("claim_reconciliation_candidates", {
    p_worker_id: workerId,
    p_limit: limit,
    p_stale_seconds: staleSeconds,
  });

  if (error || !data) {
    throw new Error(`claim_reconciliation_candidates failed: ${error?.message ?? "no_data"}`);
  }

  const claimed = data as {
    payments?: ClaimedPayment[];
    events?: ClaimedEvent[];
  };

  for (const candidate of claimed.payments ?? []) {
    report.paymentsChecked += 1;
    let providerOrderId = candidate.provider_order_id;

    try {
      if (!providerOrderId) {
        const list = await fetchRazorpayOrdersByReceipt(candidate.order_number);
        const items = Array.isArray(list?.items) ? list.items : [];
        const matched =
          items.find(
            (item) =>
              item.amount === candidate.amount_paise &&
              item.currency === "INR" &&
              item.notes?.payment_id === candidate.payment_id,
          ) ??
          items.find(
            (item) =>
              item.amount === candidate.amount_paise &&
              item.currency === "INR" &&
              item.receipt === candidate.order_number,
          );

        if (matched?.id) {
          providerOrderId = matched.id;
          await admin.rpc("complete_payment_initiation", {
            p_payment_id: candidate.payment_id,
            p_provider_order_id: providerOrderId,
            p_raw_summary: {
              receipt: matched.receipt ?? candidate.order_number,
              status: matched.status,
              reconciled_by_worker: workerId,
            },
          });
          report.paymentsRecovered += 1;
        } else {
          await admin.rpc("fail_payment_initiation", {
            p_payment_id: candidate.payment_id,
            p_initiation_status: "reconciliation_required",
            p_error_code: "RECONCILIATION_ORDER_NOT_FOUND",
            p_error_description:
              "Provider order not found at Razorpay during background reconciliation.",
          });
          report.paymentsFlagged += 1;
          continue;
        }
      }

      const paymentsList = await fetchRazorpayOrderPayments(providerOrderId);
      const paymentItems = Array.isArray(paymentsList?.items) ? paymentsList.items : [];
      const capturedPayments = paymentItems.filter(
        (item) => item.status === "captured" || item.captured === true,
      );

      for (const cap of capturedPayments) {
        const { data: capData, error: capErr } = await admin.rpc("mark_payment_captured", {
          p_provider_order_id: providerOrderId,
          p_provider_payment_id: cap.id,
          p_amount_paise: Number(cap.amount),
          p_method: cap.method || null,
          p_payload: {
            reconciled_by: workerId,
            id: cap.id,
            status: cap.status,
            amount: cap.amount,
            currency: cap.currency,
            method: cap.method,
          },
          p_currency: cap.currency || "INR",
        });
        if (!capErr) {
          report.paymentsCaptured += 1;
          void processPendingLowStockAlerts().catch(() => {});
          const capResult = capData as { confirmed?: boolean; reconciliation_required?: boolean } | null;
          if (capResult?.confirmed && !capResult?.reconciliation_required) {
            void sendOrderEventEmail({
              admin,
              orderId: candidate.order_id,
              eventKey: `order_confirmation:${candidate.order_id}`,
              template: "order_confirmation",
            }).catch(() => {});
          }
        }
      }
    } catch (err) {
      console.error("[reconcile-payments] Payment reconciliation error", {
        paymentId: candidate.payment_id,
        message: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  for (const ev of claimed.events ?? []) {
    report.eventsRetried += 1;
    try {
      const outcome = await processRazorpayWebhookEvent(admin, ev.payload);
      await admin.rpc("complete_webhook_event", {
        p_provider: "razorpay",
        p_event_id: ev.event_id,
        p_status: outcome.status,
        p_error_message: null,
      });
      report.eventsProcessed += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown";
      await admin.rpc("complete_webhook_event", {
        p_provider: "razorpay",
        p_event_id: ev.event_id,
        p_status: "failed",
        p_error_message: message.slice(0, 500),
      });
      report.eventsFailed += 1;
    }
  }

  const refundClaimRes = await admin.rpc("claim_refund_reconciliation_candidates", {
    p_worker_id: workerId,
    p_limit: limit,
    p_stale_seconds: staleSeconds,
  });
  const refundClaimData = refundClaimRes?.data;

  const claimedRefunds = ((refundClaimData as { refunds?: ClaimedRefund[] } | null)?.refunds ?? []);

  for (const cand of claimedRefunds) {
    report.refundsChecked += 1;
    if (!cand.provider_payment_id) {
      report.refundsFlagged += 1;
      continue;
    }

    try {
      const list = (await fetchRazorpayPaymentRefunds(
        cand.provider_payment_id,
      )) as unknown as { items?: Array<Record<string, unknown>> };
      const items = Array.isArray(list?.items) ? list.items : [];
      const receiptKey = cand.idempotency_key ? cand.idempotency_key.slice(0, 40) : null;

      const matched = items.find((item) => {
        if (cand.provider_refund_id && String(item.id ?? "") === cand.provider_refund_id) {
          return true;
        }
        if (receiptKey && String(item.receipt ?? "") === receiptKey) {
          return true;
        }
        const notes = item.notes as Record<string, unknown> | undefined;
        return Boolean(
          cand.idempotency_key && String(notes?.logical_refund_key ?? "") === cand.idempotency_key,
        );
      });

      if (matched?.id) {
        const providerState = String(matched.status ?? "").toLowerCase();
        const outcome =
          providerState === "processed"
            ? "processed"
            : providerState === "failed"
              ? "failed"
              : "provider_pending";

        await admin.rpc("admin_finalize_refund", {
          p_refund_id: cand.refund_id,
          p_outcome: outcome,
          p_provider_refund_id: String(matched.id),
          p_provider_status: providerState || outcome,
          p_payload: matched,
          p_error_code: outcome === "failed" ? "PROVIDER_FAILED" : null,
          p_error_message: outcome === "failed" ? "Provider refund failed" : null,
        });

        if (outcome === "processed" || outcome === "failed") {
          report.refundsFinalized += 1;
        }
      } else if (cand.attempt_count >= 3) {
        await admin.rpc("admin_finalize_refund", {
          p_refund_id: cand.refund_id,
          p_outcome: "reconciliation_required",
          p_provider_refund_id: null,
          p_provider_status: null,
          p_payload: {},
          p_error_code: "REFUND_NOT_FOUND_AT_PROVIDER",
          p_error_message: "Refund not found at Razorpay after repeated reconciliation attempts.",
        });
        report.refundsFlagged += 1;
      }
    } catch (err) {
      console.error("[reconcile-payments] Refund reconciliation error", {
        refundId: cand.refund_id,
        message: err instanceof Error ? err.message : "unknown",
      });
    }
  }

  return report;
}
