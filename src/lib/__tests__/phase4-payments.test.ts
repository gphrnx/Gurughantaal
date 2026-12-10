import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

// Hoisted mocks for server modules
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  getUser: vi.fn(),
  createRazorpayOrder: vi.fn(),
  fetchRazorpayPayment: vi.fn(),
  fetchRazorpayOrderPayments: vi.fn(),
  fetchRazorpayOrdersByReceipt: vi.fn(),
  sendTransactionalEmail: vi.fn(),
  getOrderForAccess: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    RAZORPAY_KEY_ID: "rzp_test_key",
    RAZORPAY_KEY_SECRET: "rzp_test_secret_1234567890",
    RAZORPAY_WEBHOOK_SECRET: "whsec_test_secret_1234567890",
    CRON_SECRET: "cron_test_secret_1234567890",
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
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: async () => ({ allowed: true, remaining: 10 }),
}));

vi.mock("@/lib/security", () => ({
  isSameOrigin: () => true,
  clientIpFromHeaders: () => "127.0.0.1",
  hashRateLimitKey: (s: string) => s,
}));

vi.mock("@/lib/notifications/email", () => ({
  sendTransactionalEmail: mocks.sendTransactionalEmail,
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
  };
});

import { initiateOrderPayment } from "@/lib/payments/initiation";
import { runPaymentReconciliation } from "@/lib/payments/reconciliation";
import { POST as checkoutPost } from "@/app/api/checkout/route";
import { POST as verifyPost } from "@/app/api/payments/razorpay/verify/route";
import { POST as webhookPost } from "@/app/api/payments/razorpay/webhook/route";
import { POST as reconcilePost } from "@/app/api/internal/reconcile-payments/route";

function validCheckoutBody(overrides: Record<string, unknown> = {}) {
  return {
    items: [{ variantId: "11111111-1111-4111-8111-111111111111", quantity: 1 }],
    couponCode: null,
    customerName: "Aarav Sharma",
    customerEmail: "aarav@example.com",
    customerPhone: "9876543210",
    note: "",
    address: {
      fullName: "Aarav Sharma",
      phone: "9876543210",
      email: "aarav@example.com",
      line1: "12 Temple Road",
      line2: "",
      landmark: "",
      city: "Jaipur",
      state: "Rajasthan",
      postalCode: "302001",
    },
    consent: true,
    idempotencyKey: "co_test_1234567890123456",
    guestSessionId: "gs_test_1234567890123456",
    expectedTotalPaise: 50000,
    ...overrides,
  };
}

describe("Phase 4 — Payment Integrity, Idempotency & Reconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: null } });
    mocks.sendTransactionalEmail.mockResolvedValue(undefined);
  });

  describe("Payment Initiation Lifecycle", () => {
    it("reuses an existing Razorpay order without calling Razorpay again", async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: {
          action: "reuse_existing",
          payment_id: "pay-row-1",
          order_number: "VSD-1001",
          provider_order_id: "order_rzp_existing",
          amount_paise: 50000,
          currency: "INR",
        },
        error: null,
      });

      const res = await initiateOrderPayment({
        admin: { rpc: mocks.rpc, from: mocks.from } as never,
        orderId: "ord-1",
        idempotencyKey: "k-1",
      });

      expect(res).toMatchObject({
        ok: true,
        providerOrderId: "order_rzp_existing",
        reused: true,
      });
      expect(mocks.createRazorpayOrder).not.toHaveBeenCalled();
    });

    it("handles Razorpay timeout (outcome_unknown) by recovering via receipt without duplicating", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            action: "create_provider_order",
            payment_id: "pay-row-2",
            order_number: "VSD-1002",
            amount_paise: 50000,
            currency: "INR",
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { initiation_status: "outcome_unknown" }, error: null })
        .mockResolvedValueOnce({ data: { provider_order_id: "order_rzp_recovered" }, error: null });

      mocks.createRazorpayOrder.mockRejectedValueOnce(new Error("RAZORPAY_TIMEOUT"));
      mocks.fetchRazorpayOrdersByReceipt.mockResolvedValueOnce({
        items: [
          {
            id: "order_rzp_recovered",
            amount: 50000,
            currency: "INR",
            receipt: "VSD-1002",
            status: "created",
            notes: { payment_id: "pay-row-2" },
          },
        ],
      });

      const res = await initiateOrderPayment({
        admin: { rpc: mocks.rpc, from: mocks.from } as never,
        orderId: "ord-2",
        idempotencyKey: "k-2",
      });

      expect(res).toMatchObject({
        ok: true,
        providerOrderId: "order_rzp_recovered",
        recovered: true,
      });
      expect(mocks.fetchRazorpayOrdersByReceipt).toHaveBeenCalledWith("VSD-1002");
    });

    it("does not cancel unpaid order when provider outcome remains unknown", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            action: "create_provider_order",
            payment_id: "pay-row-3",
            order_number: "VSD-1003",
            amount_paise: 50000,
            currency: "INR",
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { initiation_status: "outcome_unknown" }, error: null });

      mocks.createRazorpayOrder.mockRejectedValueOnce(new Error("RAZORPAY_TIMEOUT"));
      mocks.fetchRazorpayOrdersByReceipt.mockResolvedValueOnce({ items: [] });

      const res = await initiateOrderPayment({
        admin: { rpc: mocks.rpc, from: mocks.from } as never,
        orderId: "ord-3",
        idempotencyKey: "k-3",
      });

      expect(res).toMatchObject({
        ok: false,
        code: "PAYMENT_OUTCOME_UNKNOWN",
        canCancelUnpaidOrder: false,
      });
    });

    it("marks definite 4xx rejection as initiation_failed and allows cancelling unpaid order", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            action: "create_provider_order",
            payment_id: "pay-row-4",
            order_number: "VSD-1004",
            amount_paise: 50000,
            currency: "INR",
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { initiation_status: "initiation_failed" }, error: null });

      mocks.createRazorpayOrder.mockRejectedValueOnce({
        statusCode: 400,
        error: { code: "BAD_REQUEST_ERROR", description: "Invalid currency" },
      });

      const res = await initiateOrderPayment({
        admin: { rpc: mocks.rpc, from: mocks.from } as never,
        orderId: "ord-4",
        idempotencyKey: "k-4",
      });

      expect(res).toMatchObject({
        ok: false,
        code: "PROVIDER_REJECTED",
        canCancelUnpaidOrder: true,
      });
    });
  });

  describe("Checkout Idempotency Route", () => {
    it("returns 409 IDEMPOTENCY_CONFLICT when key is reused with different payload", async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { message: "IDEMPOTENCY_CONFLICT" },
      });

      const req = new Request("http://localhost:3000/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validCheckoutBody()),
      });
      const res = await checkoutPost(req);
      expect(res.status).toBe(409);
      const json = (await res.json()) as { code?: string };
      expect(json.code).toBe("IDEMPOTENCY_CONFLICT");
    });

    it("returns 403 IDEMPOTENCY_ACTOR_MISMATCH when another guest/user reuses a key", async () => {
      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { message: "IDEMPOTENCY_ACTOR_MISMATCH" },
      });

      const req = new Request("http://localhost:3000/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validCheckoutBody()),
      });
      const res = await checkoutPost(req);
      expect(res.status).toBe(403);
      const json = (await res.json()) as { code?: string };
      expect(json.code).toBe("IDEMPOTENCY_ACTOR_MISMATCH");
    });
  });

  describe("Payment Verification Route", () => {
    const baseOrder = {
      id: "ord-v1",
      order_number: "VSD-2001",
      customer_name: "Aarav",
      email: "aarav@example.com",
      total_paise: 50000,
      payment_status: "pending",
      fulfilment_status: "pending_confirmation",
      reconciliation_required: false,
    };

    function mockPaymentLookup(row: Record<string, unknown>) {
      mocks.from.mockReturnValue({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: row, error: null }),
            }),
          }),
        }),
      });
    }

    it("rejects invalid payment signature with 400", async () => {
      mocks.getOrderForAccess.mockResolvedValueOnce({ order: baseOrder, denied: false });
      mockPaymentLookup({
        id: "pay-1",
        provider_order_id: "order_rzp_1",
        amount_paise: 50000,
        currency: "INR",
        status: "pending",
      });

      const req = new Request("http://localhost:3000/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpayOrderId: "order_rzp_1",
          razorpayPaymentId: "pay_rzp_1",
          razorpaySignature: "0".repeat(64),
          orderNumber: "VSD-2001",
        }),
      });
      const res = await verifyPost(req);
      expect(res.status).toBe(400);
    });

    it("returns 202 pending_verification for authorized-but-uncaptured payment", async () => {
      mocks.getOrderForAccess.mockResolvedValueOnce({ order: baseOrder, denied: false });
      mockPaymentLookup({
        id: "pay-1",
        provider_order_id: "order_rzp_1",
        amount_paise: 50000,
        currency: "INR",
        status: "pending",
      });

      const sig = createHmac("sha256", "rzp_test_secret_1234567890")
        .update("order_rzp_1|pay_rzp_auth")
        .digest("hex");

      mocks.fetchRazorpayPayment.mockResolvedValueOnce({
        id: "pay_rzp_auth",
        order_id: "order_rzp_1",
        amount: 50000,
        currency: "INR",
        status: "authorized",
        captured: false,
        method: "card",
      });
      mocks.rpc.mockResolvedValueOnce({ data: { updated: true }, error: null });

      const req = new Request("http://localhost:3000/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpayOrderId: "order_rzp_1",
          razorpayPaymentId: "pay_rzp_auth",
          razorpaySignature: sig,
          orderNumber: "VSD-2001",
        }),
      });
      const res = await verifyPost(req);
      expect(res.status).toBe(202);
      const json = (await res.json()) as { status?: string; confirmed?: boolean };
      expect(json.status).toBe("pending_verification");
      expect(json.confirmed).toBe(false);
    });

    it("does not send confirmation email when capture requires reconciliation", async () => {
      mocks.getOrderForAccess.mockResolvedValueOnce({ order: baseOrder, denied: false });
      mockPaymentLookup({
        id: "pay-1",
        provider_order_id: "order_rzp_1",
        amount_paise: 50000,
        currency: "INR",
        status: "pending",
      });

      const sig = createHmac("sha256", "rzp_test_secret_1234567890")
        .update("order_rzp_1|pay_rzp_rec")
        .digest("hex");

      mocks.fetchRazorpayPayment.mockResolvedValueOnce({
        id: "pay_rzp_rec",
        order_id: "order_rzp_1",
        amount: 50000,
        currency: "INR",
        status: "captured",
        captured: true,
        method: "upi",
      });
      mocks.rpc.mockResolvedValueOnce({
        data: {
          order_number: "VSD-2001",
          already_processed: false,
          confirmed: false,
          reconciliation_required: true,
          reason: "INSUFFICIENT_STOCK_ON_CAPTURE",
        },
        error: null,
      });

      const req = new Request("http://localhost:3000/api/payments/razorpay/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          razorpayOrderId: "order_rzp_1",
          razorpayPaymentId: "pay_rzp_rec",
          razorpaySignature: sig,
          orderNumber: "VSD-2001",
        }),
      });
      const res = await verifyPost(req);
      expect(res.status).toBe(200);
      const json = (await res.json()) as { confirmed?: boolean; reconciliationRequired?: boolean };
      expect(json.confirmed).toBe(false);
      expect(json.reconciliationRequired).toBe(true);
      expect(mocks.sendTransactionalEmail).not.toHaveBeenCalled();
    });
  });

  describe("Webhook & Reconciliation Endpoints", () => {
    it("rejects invalid webhook signature with 400", async () => {
      const req = new Request("http://localhost:3000/api/payments/razorpay/webhook", {
        method: "POST",
        headers: { "x-razorpay-signature": "bad_sig" },
        body: JSON.stringify({ event: "payment.captured" }),
      });
      const res = await webhookPost(req);
      expect(res.status).toBe(400);
    });

    it("acknowledges duplicate already-processed webhook event without reprocessing", async () => {
      const payload = JSON.stringify({
        event: "payment.captured",
        created_at: 1700000000,
        payload: { payment: { entity: { id: "pay_dup", order_id: "ord_dup", amount: 50000 } } },
      });
      const sig = createHmac("sha256", "whsec_test_secret_1234567890")
        .update(payload)
        .digest("hex");

      mocks.rpc.mockResolvedValueOnce({
        data: { claimed: false, duplicate: true, status: "processed" },
        error: null,
      });

      const req = new Request("http://localhost:3000/api/payments/razorpay/webhook", {
        method: "POST",
        headers: {
          "x-razorpay-signature": sig,
          "x-razorpay-event-id": "evt_dup_1",
        },
        body: payload,
      });
      const res = await webhookPost(req);
      expect(res.status).toBe(200);
      const json = (await res.json()) as { duplicate?: boolean };
      expect(json.duplicate).toBe(true);
      expect(mocks.rpc).toHaveBeenCalledTimes(1);
    });

    it("rejects unauthenticated reconciliation calls with 401", async () => {
      const req = new Request("http://localhost:3000/api/internal/reconcile-payments", {
        method: "POST",
        headers: { authorization: "Bearer wrong_secret" },
      });
      const res = await reconcilePost(req);
      expect(res.status).toBe(401);
    });

    it("recovers missing provider_order_id and captures payment during reconciliation", async () => {
      mocks.rpc
        .mockResolvedValueOnce({
          data: {
            payments: [
              {
                payment_id: "pay-rec-1",
                order_id: "ord-rec-1",
                order_number: "VSD-3001",
                provider_order_id: null,
                amount_paise: 50000,
                currency: "INR",
                initiation_status: "outcome_unknown",
                created_at: new Date().toISOString(),
              },
            ],
            events: [],
          },
          error: null,
        })
        .mockResolvedValueOnce({ data: { provider_order_id: "order_rzp_rec_1" }, error: null })
        .mockResolvedValueOnce({ data: { confirmed: true }, error: null });

      mocks.fetchRazorpayOrdersByReceipt.mockResolvedValueOnce({
        items: [
          {
            id: "order_rzp_rec_1",
            amount: 50000,
            currency: "INR",
            receipt: "VSD-3001",
            status: "paid",
            notes: { payment_id: "pay-rec-1" },
          },
        ],
      });
      mocks.fetchRazorpayOrderPayments.mockResolvedValueOnce({
        items: [
          {
            id: "pay_rzp_rec_1",
            amount: 50000,
            currency: "INR",
            status: "captured",
            captured: true,
            method: "upi",
          },
        ],
      });

      const report = await runPaymentReconciliation({ workerId: "test-worker" });
      expect(report.paymentsChecked).toBe(1);
      expect(report.paymentsRecovered).toBe(1);
      expect(report.paymentsCaptured).toBe(1);
    });
  });
});
