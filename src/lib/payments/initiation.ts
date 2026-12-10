import "server-only";
import { business } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import {
  classifyRazorpayError,
  createRazorpayOrder,
  fetchRazorpayOrdersByReceipt,
} from "@/lib/payments/razorpay";

type AdminClient = ReturnType<typeof createAdminClient>;

export type BeginInitiationResult =
  | {
      action: "reuse_existing";
      payment_id: string;
      order_number: string;
      provider_order_id: string;
      amount_paise: number;
      currency: string;
    }
  | {
      action: "create_provider_order";
      payment_id: string;
      order_number: string;
      amount_paise: number;
      currency: string;
    }
  | {
      action: "recover_or_reconcile";
      payment_id: string;
      order_number: string;
      provider_order_id: string | null;
      amount_paise: number;
      currency: string;
      previous_status: string;
    }
  | {
      action:
        | "in_progress"
        | "already_paid"
        | "reconciliation_required"
        | "order_cancelled"
        | "order_expired";
      payment_id?: string;
      order_number: string;
      reason?: string;
    };

export type PaymentInitiationOutcome =
  | {
      ok: true;
      providerOrderId: string;
      amountPaise: number;
      paymentId: string;
      reused: boolean;
      recovered: boolean;
    }
  | {
      ok: false;
      status: number;
      code: string;
      message: string;
      canCancelUnpaidOrder: boolean;
    };

async function tryRecoverOrderByReceipt({
  admin,
  paymentId,
  orderNumber,
  amountPaise,
}: {
  admin: AdminClient;
  paymentId: string;
  orderNumber: string;
  amountPaise: number;
}): Promise<string | null> {
  try {
    const list = await fetchRazorpayOrdersByReceipt(orderNumber);
    const items = Array.isArray(list?.items) ? list.items : [];
    const matched =
      items.find(
        (item) =>
          item.amount === amountPaise &&
          item.currency === "INR" &&
          item.notes?.payment_id === paymentId,
      ) ??
      items.find(
        (item) =>
          item.amount === amountPaise &&
          item.currency === "INR" &&
          item.receipt === orderNumber,
      );

    if (!matched?.id) return null;

    const { error } = await admin.rpc("complete_payment_initiation", {
      p_payment_id: paymentId,
      p_provider_order_id: matched.id,
      p_raw_summary: {
        receipt: matched.receipt ?? orderNumber,
        status: matched.status,
        recovered_by_receipt: true,
      },
    });
    if (error) return null;
    return matched.id;
  } catch {
    return null;
  }
}

export async function initiateOrderPayment({
  admin,
  orderId,
  idempotencyKey,
}: {
  admin: AdminClient;
  orderId: string;
  idempotencyKey: string;
}): Promise<PaymentInitiationOutcome> {
  const { data, error: beginError } = await admin.rpc("begin_payment_initiation", {
    p_order_id: orderId,
    p_idempotency_key: idempotencyKey,
    p_stale_after_seconds: 30,
  });

  if (beginError || !data) {
    console.error("[payments/initiation] begin_payment_initiation failed", {
      code: beginError?.code,
    });
    return {
      ok: false,
      status: 500,
      code: "INITIATION_STATE_ERROR",
      message: "We could not prepare your payment session. Please try again.",
      canCancelUnpaidOrder: false,
    };
  }

  const state = data as BeginInitiationResult;

  if (state.action === "already_paid") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_ALREADY_PAID",
      message: "This order has already been paid. Please check your email or contact support.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action === "reconciliation_required") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_RECONCILIATION_REQUIRED",
      message:
        "This order is currently under payment review. Please do not pay again while we verify.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action === "order_cancelled") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_NOT_PAYABLE",
      message: "This order has been cancelled.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action === "order_expired") {
    return {
      ok: false,
      status: 409,
      code: "ORDER_EXPIRED",
      message: "The payment window for this order has expired. Please start a new order.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action === "in_progress") {
    return {
      ok: false,
      status: 409,
      code: "PAYMENT_INITIATION_IN_PROGRESS",
      message: "A payment session is already being prepared for this order. Please wait a moment.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action === "reuse_existing") {
    return {
      ok: true,
      providerOrderId: state.provider_order_id,
      amountPaise: state.amount_paise,
      paymentId: state.payment_id,
      reused: true,
      recovered: false,
    };
  }

  if (state.action === "recover_or_reconcile") {
    if (state.provider_order_id) {
      await admin.rpc("complete_payment_initiation", {
        p_payment_id: state.payment_id,
        p_provider_order_id: state.provider_order_id,
        p_raw_summary: { recovered_existing_id: true },
      });
      return {
        ok: true,
        providerOrderId: state.provider_order_id,
        amountPaise: state.amount_paise,
        paymentId: state.payment_id,
        reused: true,
        recovered: true,
      };
    }

    const recoveredOrderId = await tryRecoverOrderByReceipt({
      admin,
      paymentId: state.payment_id,
      orderNumber: state.order_number,
      amountPaise: state.amount_paise,
    });

    if (recoveredOrderId) {
      return {
        ok: true,
        providerOrderId: recoveredOrderId,
        amountPaise: state.amount_paise,
        paymentId: state.payment_id,
        reused: true,
        recovered: true,
      };
    }

    await admin.rpc("fail_payment_initiation", {
      p_payment_id: state.payment_id,
      p_initiation_status: "reconciliation_required",
      p_error_code: "PROVIDER_OUTCOME_UNRESOLVED",
      p_error_description: "Previous payment initiation outcome could not be confirmed at Razorpay.",
    });

    return {
      ok: false,
      status: 503,
      code: "PAYMENT_OUTCOME_UNKNOWN",
      message:
        "We could not confirm the previous payment session with Razorpay. Please wait a moment before retrying.",
      canCancelUnpaidOrder: false,
    };
  }

  if (state.action !== "create_provider_order") {
    return {
      ok: false,
      status: 500,
      code: "INITIATION_STATE_ERROR",
      message: "We could not prepare your payment session. Please try again.",
      canCancelUnpaidOrder: false,
    };
  }

  // state.action === "create_provider_order"
  try {
    const razorpayOrder = await createRazorpayOrder({
      amountPaise: state.amount_paise,
      receipt: state.order_number,
      notes: {
        order_number: state.order_number,
        payment_id: state.payment_id,
        brand: business.name,
      },
    });

    const rawSummary = {
      receipt: razorpayOrder.receipt,
      status: razorpayOrder.status,
    };

    let { error: completeError } = await admin.rpc("complete_payment_initiation", {
      p_payment_id: state.payment_id,
      p_provider_order_id: razorpayOrder.id,
      p_raw_summary: rawSummary,
    });

    // Retry local persistence once if the provider order was already created.
    if (completeError) {
      const retry = await admin.rpc("complete_payment_initiation", {
        p_payment_id: state.payment_id,
        p_provider_order_id: razorpayOrder.id,
        p_raw_summary: rawSummary,
      });
      completeError = retry.error;
    }

    if (completeError) {
      console.error("[payments/initiation] Failed to persist provider_order_id after creation", {
        paymentId: state.payment_id,
        code: completeError.code,
      });
      await admin.rpc("fail_payment_initiation", {
        p_payment_id: state.payment_id,
        p_initiation_status: "outcome_unknown",
        p_error_code: "LOCAL_PERSISTENCE_FAILED",
        p_error_description: "Provider order created but local persistence failed.",
      });
      return {
        ok: false,
        status: 502,
        code: "PAYMENT_PERSISTENCE_FAILED",
        message: "We could not finalize your payment session. Please retry in a moment.",
        canCancelUnpaidOrder: false,
      };
    }

    return {
      ok: true,
      providerOrderId: razorpayOrder.id,
      amountPaise: state.amount_paise,
      paymentId: state.payment_id,
      reused: false,
      recovered: false,
    };
  } catch (error) {
    const classified = classifyRazorpayError(error);
    console.error("[payments/initiation] Razorpay order creation failed", {
      outcome: classified.outcome,
      code: classified.code,
    });

    if (classified.outcome === "definite_failure") {
      await admin.rpc("fail_payment_initiation", {
        p_payment_id: state.payment_id,
        p_initiation_status: "initiation_failed",
        p_error_code: classified.code,
        p_error_description: classified.description,
      });
      return {
        ok: false,
        status: 502,
        code: "PROVIDER_REJECTED",
        message:
          "We could not start secure payment. No amount has been charged. Please try again shortly.",
        canCancelUnpaidOrder: true,
      };
    }

    // Uncertain outcome (timeout / network / 5xx): mark outcome_unknown and attempt immediate recovery.
    await admin.rpc("fail_payment_initiation", {
      p_payment_id: state.payment_id,
      p_initiation_status: "outcome_unknown",
      p_error_code: classified.code,
      p_error_description: classified.description,
    });

    const recoveredOrderId = await tryRecoverOrderByReceipt({
      admin,
      paymentId: state.payment_id,
      orderNumber: state.order_number,
      amountPaise: state.amount_paise,
    });

    if (recoveredOrderId) {
      return {
        ok: true,
        providerOrderId: recoveredOrderId,
        amountPaise: state.amount_paise,
        paymentId: state.payment_id,
        reused: false,
        recovered: true,
      };
    }

    return {
      ok: false,
      status: 502,
      code: "PAYMENT_OUTCOME_UNKNOWN",
      message:
        "The payment provider did not respond in time. Please retry in a moment to resume your session.",
      canCancelUnpaidOrder: false,
    };
  }
}
