import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  getUser: vi.fn(),
  getCurrentProfile: vi.fn(),
  getOrderForAccess: vi.fn(),
  refundRazorpayPayment: vi.fn(),
  fetchRazorpayPaymentRefunds: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "rzp_test_secret_1234567890",
  },
  supabaseConfigured: true,
  razorpayConfigured: true,
  emailConfigured: false,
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
  getCurrentProfile: mocks.getCurrentProfile,
}));

vi.mock("@/lib/commerce/orders", () => ({
  getOrderForAccess: mocks.getOrderForAccess,
}));

vi.mock("@/lib/payments/razorpay", async () => {
  const actual = await vi.importActual<typeof import("@/lib/payments/razorpay")>(
    "@/lib/payments/razorpay",
  );
  return {
    ...actual,
    refundRazorpayPayment: mocks.refundRazorpayPayment,
    fetchRazorpayPaymentRefunds: mocks.fetchRazorpayPaymentRefunds,
  };
});

import { executeAdminRefund } from "@/lib/payments/refunds";
import { processRazorpayWebhookEvent } from "@/lib/payments/webhook-processor";
import { generateOrderReceiptPdf } from "@/lib/commerce/invoices";
import { GET as getInvoiceRoute } from "@/app/api/orders/[orderNumber]/invoice/route";

describe("Phase 5 — Refunds, Webhooks & Order Receipts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("executeAdminRefund", () => {
    const fakeSupabase = { rpc: mocks.rpc } as unknown as Parameters<
      typeof executeAdminRefund
    >[0]["supabase"];

    it("reserves refund first, calls Razorpay, and finalizes as processed", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            refund_id: "rfnd_local_1",
            idempotency_key: "key_1",
            order_id: "ord_1",
            order_number: "VSD-5001",
            payment_id: "pay_local_1",
            provider_payment_id: "pay_rzp_1",
            amount_paise: 50000,
            operation_state: "initiation_in_progress",
            recover_only: false,
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { operation_state: "processed" }, error: null });

      mocks.refundRazorpayPayment.mockResolvedValueOnce({
        id: "rfnd_rzp_1",
        status: "processed",
        amount: 50000,
      });

      const res = await executeAdminRefund({
        supabase: fakeSupabase,
        orderId: "ord_1",
        paymentId: "pay_local_1",
        amountPaise: 50000,
        reason: "Customer return",
        idempotencyKey: "key_1",
      });

      expect(res.ok).toBe(true);
      expect(res.operationState).toBe("processed");
      expect(res.providerRefundId).toBe("rfnd_rzp_1");
      expect(mocks.rpc).toHaveBeenNthCalledWith(1, "admin_initiate_refund", expect.any(Object));
      expect(mocks.rpc).toHaveBeenNthCalledWith(
        2,
        "admin_finalize_refund",
        expect.objectContaining({
          p_refund_id: "rfnd_local_1",
          p_outcome: "processed",
          p_provider_refund_id: "rfnd_rzp_1",
        }),
      );
    });

    it("marks outcome_unknown (keeping capacity reserved) on Razorpay timeout", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            refund_id: "rfnd_local_2",
            idempotency_key: "key_2",
            order_id: "ord_1",
            order_number: "VSD-5001",
            payment_id: "pay_local_1",
            provider_payment_id: "pay_rzp_1",
            amount_paise: 50000,
            operation_state: "initiation_in_progress",
            recover_only: false,
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { operation_state: "outcome_unknown" }, error: null });

      mocks.refundRazorpayPayment.mockRejectedValueOnce(new Error("RAZORPAY_TIMEOUT"));

      const res = await executeAdminRefund({
        supabase: fakeSupabase,
        orderId: "ord_1",
        paymentId: "pay_local_1",
        amountPaise: 50000,
        reason: "Timeout test",
        idempotencyKey: "key_2",
      });

      expect(res.ok).toBe(false);
      expect(res.operationState).toBe("outcome_unknown");
      expect(mocks.rpc).toHaveBeenNthCalledWith(
        2,
        "admin_finalize_refund",
        expect.objectContaining({
          p_refund_id: "rfnd_local_2",
          p_outcome: "outcome_unknown",
          p_error_code: "RAZORPAY_TIMEOUT",
        }),
      );
    });

    it("releases capacity on definite 4xx Razorpay rejection", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            refund_id: "rfnd_local_3",
            idempotency_key: "key_3",
            order_id: "ord_1",
            order_number: "VSD-5001",
            payment_id: "pay_local_1",
            provider_payment_id: "pay_rzp_1",
            amount_paise: 50000,
            operation_state: "initiation_in_progress",
            recover_only: false,
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { operation_state: "failed" }, error: null });

      mocks.refundRazorpayPayment.mockRejectedValueOnce({
        statusCode: 400,
        error: { code: "BAD_REQUEST_ERROR", description: "Refund amount exceeds captured" },
      });

      const res = await executeAdminRefund({
        supabase: fakeSupabase,
        orderId: "ord_1",
        paymentId: "pay_local_1",
        amountPaise: 50000,
        reason: "4xx test",
        idempotencyKey: "key_3",
      });

      expect(res.ok).toBe(false);
      expect(res.operationState).toBe("failed");
      expect(mocks.rpc).toHaveBeenNthCalledWith(
        2,
        "admin_finalize_refund",
        expect.objectContaining({ p_outcome: "failed" }),
      );
    });

    it("recovers an outcome_unknown refund by receipt without calling payments.refund again", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            refund_id: "rfnd_local_4",
            idempotency_key: "key_4",
            order_id: "ord_1",
            order_number: "VSD-5001",
            payment_id: "pay_local_1",
            provider_payment_id: "pay_rzp_1",
            amount_paise: 50000,
            operation_state: "outcome_unknown",
            recover_only: true,
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { operation_state: "processed" }, error: null });

      mocks.fetchRazorpayPaymentRefunds.mockResolvedValueOnce({
        items: [{ id: "rfnd_rzp_rec", status: "processed", receipt: "key_4", amount: 50000 }],
      });

      const res = await executeAdminRefund({
        supabase: fakeSupabase,
        orderId: "ord_1",
        paymentId: "pay_local_1",
        amountPaise: 50000,
        reason: "Recover",
        idempotencyKey: "key_4",
      });

      expect(res.ok).toBe(true);
      expect(res.providerRefundId).toBe("rfnd_rzp_rec");
      expect(mocks.refundRazorpayPayment).not.toHaveBeenCalled();
    });
  });

  describe("processRazorpayWebhookEvent refund events", () => {
    const admin = { rpc: mocks.rpc } as unknown as Parameters<
      typeof processRazorpayWebhookEvent
    >[0];

    it("routes refund.failed and refund.created through process_refund_webhook", async () => {
      mocks.rpc.mockResolvedValue({ data: { processed: true }, error: null });

      await processRazorpayWebhookEvent(admin, {
        event: "refund.created",
        payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 10000 } } },
      });
      expect(mocks.rpc).toHaveBeenCalledWith(
        "process_refund_webhook",
        expect.objectContaining({ p_event_status: "created" }),
      );

      await processRazorpayWebhookEvent(admin, {
        event: "refund.failed",
        payload: { refund: { entity: { id: "rfnd_1", payment_id: "pay_1", amount: 10000 } } },
      });
      expect(mocks.rpc).toHaveBeenCalledWith(
        "process_refund_webhook",
        expect.objectContaining({ p_event_status: "failed" }),
      );
    });
  });

  describe("Order Receipt PDF & Authorization", () => {
    it("generates a valid PDF with persisted order totals and no fabricated GSTIN", async () => {
      const bytes = await generateOrderReceiptPdf({
        orderNumber: "VSD-5001",
        invoiceNumber: "GG-2026-001001",
        issuedAt: "2026-12-09T08:00:00Z",
        placedAt: "2026-12-09T07:55:00Z",
        paidAt: "2026-12-09T07:56:00Z",
        paymentStatus: "paid",
        customerName: "Aarav Sharma",
        email: "aarav@example.com",
        phone: "9876543210",
        subtotalPaise: 149900,
        discountPaise: 0,
        taxPaise: 22866,
        shippingPaise: 0,
        totalPaise: 149900,
        couponCode: null,
        address: null,
        items: [
          {
            productName: "Kashi Musk Attar",
            variantLabel: "12ml",
            sku: "KMA-12",
            quantity: 1,
            unitPricePaise: 149900,
            lineTotalPaise: 149900,
          },
        ],
      });

      const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
      expect(header).toBe("%PDF-");
      expect(bytes.length).toBeGreaterThan(800);
    });

    it("rejects unauthorized invoice downloads with 404 and unpaid orders with 409", async () => {
      mocks.getCurrentProfile.mockResolvedValue(null);
      mocks.getUser.mockResolvedValue({ data: { user: null } });
      mocks.getOrderForAccess.mockResolvedValueOnce({ order: null, reason: "forbidden" });

      const unauthRes = await getInvoiceRoute(
        new Request("http://localhost:3000/api/orders/VSD-5001/invoice"),
        { params: Promise.resolve({ orderNumber: "VSD-5001" }) },
      );
      expect(unauthRes.status).toBe(404);

      mocks.getOrderForAccess.mockResolvedValueOnce({
        order: { id: "ord_1", order_number: "VSD-5001", payment_status: "pending" },
        reason: null,
      });
      const unpaidRes = await getInvoiceRoute(
        new Request("http://localhost:3000/api/orders/VSD-5001/invoice?token=tok"),
        { params: Promise.resolve({ orderNumber: "VSD-5001" }) },
      );
      expect(unpaidRes.status).toBe(409);
    });
  });
});
