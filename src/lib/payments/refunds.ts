import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { razorpayConfigured } from "@/lib/env";
import {
  classifyRazorpayError,
  fetchRazorpayPaymentRefunds,
  refundRazorpayPayment,
} from "@/lib/payments/razorpay";

export type RefundExecutionResult = {
  ok: boolean;
  refundId?: string;
  providerRefundId?: string | null;
  operationState:
    | "processed"
    | "provider_pending"
    | "failed"
    | "outcome_unknown"
    | "reconciliation_required";
  errorCode?: string;
  message?: string;
  amountPaise?: number;
};

type InitiateRpcResult = {
  refund_id: string;
  idempotency_key: string;
  order_id: string;
  order_number: string;
  payment_id: string;
  provider_payment_id: string;
  provider_refund_id?: string | null;
  amount_paise: number;
  operation_state: string;
  already_processed?: boolean;
  already_pending?: boolean;
  recover_only?: boolean;
};

function matchProviderRefund(
  items: Array<Record<string, unknown>>,
  idempotencyKey: string,
): Record<string, unknown> | undefined {
  const receiptKey = idempotencyKey.slice(0, 40);
  return items.find((item) => {
    const notes = item.notes as Record<string, unknown> | undefined;
    return (
      String(item.receipt ?? "") === receiptKey ||
      String(notes?.logical_refund_key ?? "") === idempotencyKey
    );
  });
}

export async function executeAdminRefund({
  supabase,
  orderId,
  paymentId,
  amountPaise,
  reason,
  idempotencyKey,
}: {
  supabase: SupabaseClient;
  orderId: string;
  paymentId: string;
  amountPaise: number;
  reason: string;
  idempotencyKey?: string;
}): Promise<RefundExecutionResult> {
  if (!razorpayConfigured) {
    return {
      ok: false,
      operationState: "failed",
      errorCode: "RAZORPAY_NOT_CONFIGURED",
      message: "Razorpay credentials are not configured.",
    };
  }

  // 1. Reserve capacity transactionally and commit BEFORE any external HTTP call.
  const { data: initData, error: initError } = await supabase.rpc("admin_initiate_refund", {
    p_order_id: orderId,
    p_payment_id: paymentId,
    p_amount_paise: amountPaise,
    p_reason: reason,
    p_idempotency_key: idempotencyKey ?? null,
  });

  if (initError || !initData) {
    const code = initError?.message || "REFUND_INITIATE_FAILED";
    return {
      ok: false,
      operationState: "failed",
      errorCode: code,
      message: code,
    };
  }

  const reserved = initData as InitiateRpcResult;

  if (reserved.already_processed) {
    return {
      ok: true,
      refundId: reserved.refund_id,
      providerRefundId: reserved.provider_refund_id ?? null,
      operationState: "processed",
      amountPaise: reserved.amount_paise,
    };
  }

  if (reserved.already_pending) {
    return {
      ok: true,
      refundId: reserved.refund_id,
      providerRefundId: reserved.provider_refund_id ?? null,
      operationState: "provider_pending",
      amountPaise: reserved.amount_paise,
    };
  }

  // 2. If recovering an uncertain/stale refund, check Razorpay first without creating a duplicate.
  if (reserved.recover_only) {
    try {
      const list = (await fetchRazorpayPaymentRefunds(
        reserved.provider_payment_id,
      )) as unknown as { items?: Array<Record<string, unknown>> };
      const matched = matchProviderRefund(
        Array.isArray(list?.items) ? list.items : [],
        reserved.idempotency_key,
      );

      if (matched?.id) {
        const providerState = String(matched.status ?? "").toLowerCase();
        const outcome =
          providerState === "processed"
            ? "processed"
            : providerState === "failed"
              ? "failed"
              : "provider_pending";

        await supabase.rpc("admin_finalize_refund", {
          p_refund_id: reserved.refund_id,
          p_outcome: outcome,
          p_provider_refund_id: String(matched.id),
          p_provider_status: providerState || outcome,
          p_payload: matched,
          p_error_code: outcome === "failed" ? "PROVIDER_FAILED" : null,
          p_error_message: outcome === "failed" ? "Provider refund failed" : null,
        });

        return {
          ok: outcome !== "failed",
          refundId: reserved.refund_id,
          providerRefundId: String(matched.id),
          operationState: outcome,
          amountPaise: reserved.amount_paise,
        };
      }

      await supabase.rpc("admin_finalize_refund", {
        p_refund_id: reserved.refund_id,
        p_outcome: "reconciliation_required",
        p_provider_refund_id: null,
        p_provider_status: null,
        p_payload: {},
        p_error_code: "PROVIDER_REFUND_NOT_FOUND",
        p_error_message:
          "No matching refund found at Razorpay during recovery. Verify in Razorpay Dashboard before retrying.",
      });

      return {
        ok: false,
        refundId: reserved.refund_id,
        operationState: "reconciliation_required",
        errorCode: "PROVIDER_REFUND_NOT_FOUND",
        amountPaise: reserved.amount_paise,
      };
    } catch (err) {
      const classified = classifyRazorpayError(err);
      await supabase.rpc("admin_finalize_refund", {
        p_refund_id: reserved.refund_id,
        p_outcome: "outcome_unknown",
        p_provider_refund_id: null,
        p_provider_status: null,
        p_payload: {},
        p_error_code: classified.code,
        p_error_message: classified.description,
      });

      return {
        ok: false,
        refundId: reserved.refund_id,
        operationState: "outcome_unknown",
        errorCode: classified.code,
        message: classified.description,
        amountPaise: reserved.amount_paise,
      };
    }
  }

  // 3. Execute external provider refund (outside DB transaction / locks).
  try {
    const refund = (await refundRazorpayPayment({
      paymentId: reserved.provider_payment_id,
      amountPaise: reserved.amount_paise,
      receipt: reserved.idempotency_key,
      notes: {
        order_number: reserved.order_number,
        logical_refund_key: reserved.idempotency_key,
        reason: reason.slice(0, 200),
      },
    })) as unknown as Record<string, unknown>;

    const providerRefundId = String(refund.id ?? "");
    const providerState = String(refund.status ?? "").toLowerCase();

    if (!providerRefundId) {
      await supabase.rpc("admin_finalize_refund", {
        p_refund_id: reserved.refund_id,
        p_outcome: "outcome_unknown",
        p_provider_refund_id: null,
        p_provider_status: providerState || null,
        p_payload: refund,
        p_error_code: "MISSING_PROVIDER_REFUND_ID",
        p_error_message: "Provider returned refund response without an ID.",
      });
      return {
        ok: false,
        refundId: reserved.refund_id,
        operationState: "outcome_unknown",
        errorCode: "MISSING_PROVIDER_REFUND_ID",
        amountPaise: reserved.amount_paise,
      };
    }

    const outcome =
      providerState === "failed"
        ? "failed"
        : providerState === "processed"
          ? "processed"
          : "provider_pending";

    const { error: finalizeError } = await supabase.rpc("admin_finalize_refund", {
      p_refund_id: reserved.refund_id,
      p_outcome: outcome,
      p_provider_refund_id: providerRefundId,
      p_provider_status: providerState || outcome,
      p_payload: refund,
      p_error_code: outcome === "failed" ? "PROVIDER_REFUND_FAILED" : null,
      p_error_message: outcome === "failed" ? "Provider returned failed refund status" : null,
    });

    if (finalizeError) {
      // Provider refund succeeded/pending, but local finalization failed.
      // Capacity remains reserved in 'initiation_in_progress' until reconciliation recovers it.
      return {
        ok: false,
        refundId: reserved.refund_id,
        providerRefundId,
        operationState: "reconciliation_required",
        errorCode: "LOCAL_FINALIZE_FAILED",
        message: finalizeError.message,
        amountPaise: reserved.amount_paise,
      };
    }

    return {
      ok: outcome !== "failed",
      refundId: reserved.refund_id,
      providerRefundId,
      operationState: outcome,
      errorCode: outcome === "failed" ? "PROVIDER_REFUND_FAILED" : undefined,
      amountPaise: reserved.amount_paise,
    };
  } catch (err) {
    const classified = classifyRazorpayError(err);
    const outcome = classified.outcome === "definite_failure" ? "failed" : "outcome_unknown";

    await supabase.rpc("admin_finalize_refund", {
      p_refund_id: reserved.refund_id,
      p_outcome: outcome,
      p_provider_refund_id: null,
      p_provider_status: null,
      p_payload: {},
      p_error_code: classified.code,
      p_error_message: classified.description,
    });

    return {
      ok: false,
      refundId: reserved.refund_id,
      operationState: outcome,
      errorCode: classified.code,
      message: classified.description,
      amountPaise: reserved.amount_paise,
    };
  }
}
