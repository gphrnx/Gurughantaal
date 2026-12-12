import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  getUser: vi.fn(),
  getOrderForAccess: vi.fn(),
  createRazorpayOrder: vi.fn(),
  fetchRazorpayPayment: vi.fn(),
  fetchRazorpayOrderPayments: vi.fn(),
  fetchRazorpayOrdersByReceipt: vi.fn(),
  refundRazorpayPayment: vi.fn(),
  fetchRazorpayPaymentRefunds: vi.fn(),
  resendSend: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: mocks.resendSend,
    };
  },
}));

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "http://localhost:3001",
    NEXT_PUBLIC_RAZORPAY_KEY_ID: "rzp_test_1234567890",
    RAZORPAY_KEY_ID: "rzp_test_1234567890",
    RAZORPAY_KEY_SECRET: "rzp_test_secret_1234567890",
    RAZORPAY_WEBHOOK_SECRET: "whsec_test_secret_1234567890",
    RESEND_API_KEY: "re_test_key_1234567890",
    EMAIL_FROM: "orders@gurughantaal.example",
    EMAIL_REPLY_TO: "support@gurughantaal.example",
    CRON_SECRET: "cron_test_secret_1234567890",
  },
  supabaseConfigured: true,
  razorpayConfigured: true,
  emailConfigured: true,
  business: { name: "Vasudhaiva" },
}));

vi.mock("@/lib/supabase/public", () => ({
  createAdminClient: () => ({
    rpc: mocks.rpc,
    from: mocks.from,
  }),
}));

vi.mock("@/lib/supabase/auth", () => ({
  createAuthClient: async () => ({
    auth: { getUser: mocks.getUser },
  }),
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: async () => ({ allowed: true, remaining: 10 }),
}));

vi.mock("@/lib/security", () => ({
  isSameOrigin: () => true,
  clientIpFromHeaders: () => "127.0.0.1",
  hashRateLimitKey: (s: string) => s,
}));

vi.mock("@/lib/commerce/orders", async () => {
  const actual = await vi.importActual<typeof import("@/lib/commerce/orders")>("@/lib/commerce/orders");
  return {
    ...actual,
    getOrderForAccess: mocks.getOrderForAccess,
  };
});

vi.mock("@/lib/payments/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/payments/razorpay")>("@/lib/payments/razorpay");
  return {
    ...actual,
    createRazorpayOrder: mocks.createRazorpayOrder,
    fetchRazorpayPayment: mocks.fetchRazorpayPayment,
    fetchRazorpayOrderPayments: mocks.fetchRazorpayOrderPayments,
    fetchRazorpayOrdersByReceipt: mocks.fetchRazorpayOrdersByReceipt,
    refundRazorpayPayment: mocks.refundRazorpayPayment,
    fetchRazorpayPaymentRefunds: mocks.fetchRazorpayPaymentRefunds,
  };
});

import { isRazorpayTestMode, verifyPaymentSignature, verifyWebhookSignature } from "@/lib/payments/razorpay";
import { processRazorpayWebhookEvent } from "@/lib/payments/webhook-processor";
import { executeAdminRefund } from "@/lib/payments/refunds";
import { runPaymentReconciliation } from "@/lib/payments/reconciliation";
import { dispatchIdempotentNotification, renderOrderEmailHtml } from "@/lib/notifications/email";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";
import { POST as verifyPost } from "@/app/api/payments/razorpay/verify/route";
import { POST as orderPost } from "@/app/api/payments/razorpay/order/route";
import { POST as webhookPost } from "@/app/api/payments/razorpay/webhook/route";

function createNotificationTableMock({
  existingRow = null,
}: {
  existingRow?: { id: string; status: string; attempts: number } | null;
} = {}) {
  const updateEq = vi.fn().mockResolvedValue({ data: null, error: null });
  const update = vi.fn().mockReturnValue({ eq: updateEq });
  const insertSingle = vi.fn().mockResolvedValue({
    data: { id: "notif_1", attempts: 0 },
    error: null,
  });
  const insertSelect = vi.fn().mockReturnValue({ single: insertSingle });
  const insert = vi.fn().mockReturnValue({ select: insertSelect });
  const maybeSingle = vi.fn().mockResolvedValue({ data: existingRow, error: null });
  const selectEq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq: selectEq });

  return {
    table: { select, insert, update },
    spies: { insert, update, updateEq },
  };
}

function makeOrderSnapshot() {
  return {
    id: "ord_1",
    order_number: "VSD-7001",
    customer_name: "Meera Devi",
    email: "meera@example.com",
    subtotal_paise: 50000,
    discount_paise: 5000,
    shipping_paise: 0,
    total_paise: 45000,
    order_items: [
      {
        product_name: "Sandalwood Agarbatti",
        variant_label: "100g Box",
        quantity: 2,
        line_total_paise: 50000,
      },
    ],
    order_addresses: {
      full_name: "Meera Devi",
      phone: "9876543210",
      line1: "21 Ashram Marg",
      line2: null,
      city: "Jaipur",
      state: "Rajasthan",
      postal_code: "302001",
    },
    shipments: [
      {
        courier_name: "BlueDart",
        tracking_number: "BD123456789IN",
        tracking_url: "https://bluedart.example/track/BD123456789IN",
        estimated_delivery_from: "2026-12-15",
        estimated_delivery_to: "2026-12-18",
      },
    ],
  };
}

describe("Phase F7 — Payments, Webhooks, Refunds & Notifications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: null } });
  });

  it("confirms Razorpay Test Mode and verifies HMAC signatures", () => {
    expect(isRazorpayTestMode()).toBe(true);
    const sig = createHmac("sha256", "rzp_test_secret_1234567890")
      .update("order_test_1|pay_test_1")
      .digest("hex");
    expect(
      verifyPaymentSignature({
        orderId: "order_test_1",
        paymentId: "pay_test_1",
        signature: sig,
      }),
    ).toBe(true);
    expect(
      verifyPaymentSignature({
        orderId: "order_test_1",
        paymentId: "pay_test_1",
        signature: "forged_signature",
      }),
    ).toBe(false);

    const raw = JSON.stringify({ event: "payment.captured" });
    const whSig = createHmac("sha256", "whsec_test_secret_1234567890").update(raw).digest("hex");
    expect(verifyWebhookSignature(raw, whSig)).toBe(true);
    expect(verifyWebhookSignature(raw, "bad")).toBe(false);
  });

  it("handles successful verified payment, records signature_verified, and prevents duplicate callback emails", async () => {
    const notifMock = createNotificationTableMock();
    mocks.getOrderForAccess.mockResolvedValue({
      order: {
        id: "ord_1",
        order_number: "VSD-7001",
        customer_name: "Meera Devi",
        email: "meera@example.com",
        total_paise: 45000,
        payment_status: "pending",
        fulfilment_status: "pending_confirmation",
        reconciliation_required: false,
      },
      denied: false,
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "payments") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "pay_1",
                    provider_order_id: "order_rzp_7001",
                    amount_paise: 45000,
                    currency: "INR",
                    status: "pending",
                  },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: makeOrderSnapshot(), error: null }),
            }),
          }),
        };
      }
      if (table === "notification_logs") {
        return notifMock.table;
      }
      return {};
    });

    const sig = createHmac("sha256", "rzp_test_secret_1234567890")
      .update("order_rzp_7001|pay_rzp_7001")
      .digest("hex");

    mocks.fetchRazorpayPayment.mockResolvedValue({
      id: "pay_rzp_7001",
      order_id: "order_rzp_7001",
      amount: 45000,
      currency: "INR",
      status: "captured",
      captured: true,
      method: "upi",
    });

    mocks.rpc
      .mockResolvedValueOnce({
        data: { already_processed: false, confirmed: true, reconciliation_required: false },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });

    mocks.resendSend.mockResolvedValue({ data: { id: "email_1" }, error: null });

    const req = new Request("http://localhost:3001/api/payments/razorpay/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        razorpayOrderId: "order_rzp_7001",
        razorpayPaymentId: "pay_rzp_7001",
        razorpaySignature: sig,
        orderNumber: "VSD-7001",
      }),
    });

    const res = await verifyPost(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { status?: string; confirmed?: boolean };
    expect(json.status).toBe("paid");
    expect(json.confirmed).toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("record_payment_signature_verified", {
      p_provider_order_id: "order_rzp_7001",
      p_provider_payment_id: "pay_rzp_7001",
    });

    // Duplicate callback when order is already paid returns alreadyVerified without calling Razorpay or Resend
    mocks.getOrderForAccess.mockResolvedValueOnce({
      order: {
        id: "ord_1",
        order_number: "VSD-7001",
        payment_status: "paid",
        fulfilment_status: "confirmed",
        reconciliation_required: false,
      },
      denied: false,
    });
    const dupRes = await verifyPost(
      new Request("http://localhost:3001/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpayOrderId: "order_rzp_7001",
          razorpayPaymentId: "pay_rzp_7001",
          razorpaySignature: sig,
          orderNumber: "VSD-7001",
        }),
      }),
    );
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as { alreadyVerified?: boolean };
    expect(dupJson.alreadyVerified).toBe(true);
    expect(mocks.fetchRazorpayPayment).toHaveBeenCalledTimes(1);
  });

  it("rejects unauthorized payment order/verify requests with 404", async () => {
    mocks.getOrderForAccess.mockResolvedValue({ order: null, denied: true });

    const orderRes = await orderPost(
      new Request("http://localhost:3001/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: "VSD-7001" }),
      }),
    );
    expect(orderRes.status).toBe(404);

    const verifyRes = await verifyPost(
      new Request("http://localhost:3001/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpayOrderId: "order_rzp_7001",
          razorpayPaymentId: "pay_rzp_7001",
          razorpaySignature: "sig_1234567890abcdef",
          orderNumber: "VSD-7001",
        }),
      }),
    );
    expect(verifyRes.status).toBe(404);
  });

  it("handles out-of-order payment.failed webhook after capture without sending failure email", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { order_number: "VSD-7001", already_paid: true },
      error: null,
    });

    const outcome = await processRazorpayWebhookEvent(
      { rpc: mocks.rpc, from: mocks.from } as never,
      {
        event: "payment.failed",
        payload: {
          payment: {
            entity: {
              id: "pay_late_fail",
              order_id: "order_rzp_7001",
              error_description: "Bank timeout",
            },
          },
        },
      },
    );

    expect(outcome.status).toBe("processed");
    expect(mocks.rpc).toHaveBeenCalledWith("mark_payment_failed", {
      p_provider_order_id: "order_rzp_7001",
      p_reason: "Bank timeout",
    });
    expect(mocks.resendSend).not.toHaveBeenCalled();
  });

  it("extracts refund payment_id on refund webhook and processes idempotently", async () => {
    const payload = JSON.stringify({
      event: "refund.processed",
      created_at: 1700000500,
      payload: {
        refund: {
          entity: {
            id: "rfnd_test_1",
            payment_id: "pay_rzp_7001",
            amount: 45000,
          },
        },
      },
    });
    const sig = createHmac("sha256", "whsec_test_secret_1234567890").update(payload).digest("hex");

    mocks.rpc
      .mockResolvedValueOnce({ data: { claimed: true }, error: null })
      .mockResolvedValueOnce({
        data: { reconciliation_required: false, order_id: "ord_1" },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: null });

    const notifMock = createNotificationTableMock();
    mocks.from.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: makeOrderSnapshot(), error: null }),
            }),
          }),
        };
      }
      if (table === "notification_logs") return notifMock.table;
      return {};
    });
    mocks.resendSend.mockResolvedValue({ data: { id: "email_rfnd" }, error: null });

    const res = await webhookPost(
      new Request("http://localhost:3001/api/payments/razorpay/webhook", {
        method: "POST",
        headers: {
          "x-razorpay-signature": sig,
          "x-razorpay-event-id": "evt_rfnd_1",
        },
        body: payload,
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "claim_webhook_event",
      expect.objectContaining({
        p_event_type: "refund.processed",
        p_provider_payment_id: "pay_rzp_7001",
      }),
    );
  });

  it("supports full, partial, and idempotent duplicate refunds via executeAdminRefund", async () => {
    const supabase = { rpc: mocks.rpc } as never;

    // 1. Full refund
    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          refund_id: "rfnd_local_1",
          idempotency_key: "idem_rfnd_full",
          order_id: "ord_1",
          order_number: "VSD-7001",
          payment_id: "pay_1",
          provider_payment_id: "pay_rzp_7001",
          amount_paise: 45000,
          operation_state: "initiated",
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true }, error: null });
    mocks.refundRazorpayPayment.mockResolvedValueOnce({
      id: "rfnd_rzp_1",
      status: "processed",
    });

    const fullRes = await executeAdminRefund({
      supabase,
      orderId: "ord_1",
      paymentId: "pay_1",
      amountPaise: 45000,
      reason: "Customer cancelled before dispatch",
    });
    expect(fullRes.ok).toBe(true);
    expect(fullRes.operationState).toBe("processed");
    expect(fullRes.providerRefundId).toBe("rfnd_rzp_1");

    // 2. Partial refund
    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          refund_id: "rfnd_local_2",
          idempotency_key: "idem_rfnd_partial",
          order_id: "ord_1",
          order_number: "VSD-7001",
          payment_id: "pay_1",
          provider_payment_id: "pay_rzp_7001",
          amount_paise: 15000,
          operation_state: "initiated",
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { ok: true }, error: null });
    mocks.refundRazorpayPayment.mockResolvedValueOnce({
      id: "rfnd_rzp_2",
      status: "processed",
    });

    const partialRes = await executeAdminRefund({
      supabase,
      orderId: "ord_1",
      paymentId: "pay_1",
      amountPaise: 15000,
      reason: "Partial item refund",
    });
    expect(partialRes.ok).toBe(true);
    expect(partialRes.amountPaise).toBe(15000);

    // 3. Duplicate refund request (already_processed)
    mocks.rpc.mockResolvedValueOnce({
      data: {
        refund_id: "rfnd_local_1",
        provider_refund_id: "rfnd_rzp_1",
        amount_paise: 45000,
        already_processed: true,
      },
      error: null,
    });
    const dupRes = await executeAdminRefund({
      supabase,
      orderId: "ord_1",
      paymentId: "pay_1",
      amountPaise: 45000,
      reason: "Duplicate click",
      idempotencyKey: "idem_rfnd_full",
    });
    expect(dupRes.ok).toBe(true);
    expect(dupRes.operationState).toBe("processed");
    expect(mocks.refundRazorpayPayment).toHaveBeenCalledTimes(2);
  });

  it("reconciles interrupted checkout payment and triggers order_confirmation email", async () => {
    const notifMock = createNotificationTableMock();
    mocks.rpc
      .mockResolvedValueOnce({
        data: {
          payments: [
            {
              payment_id: "pay_interrupted",
              order_id: "ord_1",
              order_number: "VSD-7001",
              provider_order_id: "order_rzp_7001",
              amount_paise: 45000,
              currency: "INR",
              initiation_status: "provider_order_created",
              created_at: new Date().toISOString(),
            },
          ],
          events: [],
        },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { confirmed: true, reconciliation_required: false },
        error: null,
      })
      .mockResolvedValueOnce({ data: { refunds: [] }, error: null });

    mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce({
      items: [
        {
          id: "pay_rzp_interrupted",
          status: "captured",
          captured: true,
          amount: 45000,
          currency: "INR",
          method: "card",
        },
      ],
    });
    mocks.from.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: makeOrderSnapshot(), error: null }),
            }),
          }),
        };
      }
      if (table === "notification_logs") return notifMock.table;
      return {};
    });
    mocks.resendSend.mockResolvedValue({ data: { id: "email_rec" }, error: null });

    const report = await runPaymentReconciliation({ workerId: "test-worker" });
    expect(report.paymentsChecked).toBe(1);
    expect(report.paymentsCaptured).toBe(1);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "mark_payment_captured",
      expect.objectContaining({
        p_provider_order_id: "order_rzp_7001",
        p_provider_payment_id: "pay_rzp_interrupted",
      }),
    );
  });

  it("prevents duplicate notifications, retries transient failures, and logs permanent failures", async () => {
    // 1. Already sent -> skipped
    const sentMock = createNotificationTableMock({
      existingRow: { id: "notif_sent", status: "sent", attempts: 1 },
    });
    mocks.from.mockReturnValue(sentMock.table);
    const skipped = await dispatchIdempotentNotification({
      eventKey: "order_confirmation:ord_1",
      template: "order_confirmation",
      recipient: "meera@example.com",
      subject: "Order confirmed",
      html: "<p>Confirmed</p>",
      retryDelayMs: 0,
    });
    expect(skipped.sent).toBe(false);
    expect(skipped.skipped).toBe(true);
    expect(mocks.resendSend).not.toHaveBeenCalled();

    // 2. Transient failure then success on retry 2
    const retryMock = createNotificationTableMock();
    mocks.from.mockReturnValue(retryMock.table);
    mocks.resendSend
      .mockResolvedValueOnce({ data: null, error: { message: "Temporary 503" } })
      .mockResolvedValueOnce({ data: { id: "email_ok" }, error: null });

    const recovered = await dispatchIdempotentNotification({
      eventKey: "payment_confirmation:ord_1",
      template: "payment_confirmation",
      recipient: "meera@example.com",
      subject: "Payment received",
      html: "<p>Paid</p>",
      maxAttempts: 3,
      retryDelayMs: 0,
    });
    expect(recovered.sent).toBe(true);
    expect(recovered.attempts).toBe(2);
    expect(retryMock.spies.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "sent", attempts: 2, last_error: null }),
    );

    // 3. Permanent failure logs last_error and status: failed
    const failMock = createNotificationTableMock();
    mocks.from.mockReturnValue(failMock.table);
    mocks.resendSend.mockResolvedValue({ data: null, error: { message: "Invalid recipient" } });

    const failed = await dispatchIdempotentNotification({
      eventKey: "payment_failure:ord_2",
      template: "payment_failure",
      recipient: "bad@example.com",
      subject: "Payment failed",
      html: "<p>Failed</p>",
      maxAttempts: 2,
      retryDelayMs: 0,
    });
    expect(failed.sent).toBe(false);
    expect(failed.reason).toBe("send_failed");
    expect(failMock.spies.update).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        attempts: 2,
        last_error: "Invalid recipient",
      }),
    );
  });

  it("renders responsive branded HTML templates with order items, shipping, tracking, and HTML escaping", async () => {
    const html = renderOrderEmailHtml({
      heading: "Your order is on its way.",
      introParagraphs: ["Hello <Meera>, your order has shipped."],
      orderNumber: "VSD-7001",
      items: [
        {
          productName: "Sandalwood Agarbatti",
          variantLabel: "100g Box",
          quantity: 2,
          lineTotalPaise: 50000,
        },
      ],
      subtotalPaise: 50000,
      discountPaise: 5000,
      shippingPaise: 0,
      totalPaise: 45000,
      address: {
        fullName: "Meera Devi",
        phone: "9876543210",
        line1: "21 Ashram Marg",
        city: "Jaipur",
        state: "Rajasthan",
        postalCode: "302001",
      },
      shipment: {
        courierName: "BlueDart",
        trackingNumber: "BD123456789IN",
        trackingUrl: "https://bluedart.example/track/BD123456789IN",
      },
      ctaLabel: "Track shipment",
      ctaHref: "https://bluedart.example/track/BD123456789IN",
    });

    expect(html).toContain("Gurughantaal");
    expect(html).toContain("Vasudhaiva Kutumbakam");
    expect(html).toContain("VSD-7001");
    expect(html).toContain("Sandalwood Agarbatti");
    expect(html).toContain("BD123456789IN");
    expect(html).toContain("BlueDart");
    expect(html).toContain("&lt;Meera&gt;");
    expect(html).not.toContain("<Meera>");

    // Also verify sendOrderEventEmail dispatches shipment_confirmation cleanly
    const notifMock = createNotificationTableMock();
    mocks.from.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: makeOrderSnapshot(), error: null }),
            }),
          }),
        };
      }
      if (table === "notification_logs") return notifMock.table;
      return {};
    });
    mocks.resendSend.mockResolvedValue({ data: { id: "email_ship" }, error: null });

    const shipRes = await sendOrderEventEmail({
      admin: { from: mocks.from, rpc: mocks.rpc } as never,
      orderId: "ord_1",
      eventKey: "shipment_confirmation:ord_1",
      template: "shipment_confirmation",
    });
    expect(shipRes.sent).toBe(true);
  });
});
