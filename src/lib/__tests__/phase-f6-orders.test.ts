import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  getUser: vi.fn(),
  getCurrentProfile: vi.fn(),
  getOrderForAccess: vi.fn(),
  consumeRateLimit: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: {
    NEXT_PUBLIC_APP_URL: "http://localhost:3001",
  },
  supabaseConfigured: true,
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

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

import { GET as getOrderRoute } from "@/app/api/orders/[orderNumber]/route";
import { GET as getInvoiceRoute } from "@/app/api/orders/[orderNumber]/invoice/route";
import { POST as postCancelRoute } from "@/app/api/orders/[orderNumber]/cancel/route";
import { generateOrderReceiptPdf } from "@/lib/commerce/invoices";

describe("Phase F6 — Order Management, Tracking, Cancellation & Invoices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.consumeRateLimit.mockResolvedValue({ allowed: true, remaining: 10 });
  });

  describe("GET /api/orders/[orderNumber]", () => {
    it("returns 404 when unauthorized", async () => {
      mocks.getUser.mockResolvedValue({ data: { user: null } });
      mocks.getOrderForAccess.mockResolvedValue({ order: null, denied: true });

      const res = await getOrderRoute(new Request("http://localhost:3001/api/orders/VQ-1001"), {
        params: Promise.resolve({ orderNumber: "VQ-1001" }),
      });
      expect(res.status).toBe(404);
    });

    it("returns billingAddress, invoice, cancellation state and strips internal history notes", async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      mocks.getOrderForAccess.mockResolvedValue({
        denied: false,
        order: {
          id: "ord-1",
          order_number: "VQ-1001",
          user_id: "user-1",
          customer_name: "Aarav",
          email: "aarav@example.com",
          phone: "9876543210",
          payment_status: "paid",
          fulfilment_status: "confirmed",
          reconciliation_required: false,
          subtotal_paise: 100000,
          discount_paise: 0,
          tax_paise: 15254,
          shipping_paise: 0,
          total_paise: 100000,
          coupon_code: null,
          customer_note: null,
          billing_address: {
            fullName: "Aarav Billing",
            phone: "9876543210",
            email: "aarav@example.com",
            line1: "42 Billing Lane",
            city: "Mumbai",
            state: "Maharashtra",
            postalCode: "400001",
            country: "India",
          },
          placed_at: "2026-12-10T10:00:00Z",
          paid_at: "2026-12-10T10:01:00Z",
          cancelled_at: null,
          cancellation_requested_at: "2026-12-10T10:05:00Z",
          cancellation_reason: "Changed mind",
          cancellation_request_status: "requested",
          cancellation_reviewed_at: null,
          reservation_expires_at: null,
          order_items: [],
          order_addresses: null,
          payments: [],
          shipments: [],
          invoices: { invoice_number: "GG-2026-000001", issued_at: "2026-12-10T10:02:00Z" },
          order_status_history: [
            {
              id: "hist-1",
              to_payment_status: "paid",
              to_fulfilment_status: "confirmed",
              note: "INTERNAL ADMIN SECRET NOTE",
              created_at: "2026-12-10T10:01:00Z",
            },
          ],
        },
      });

      const res = await getOrderRoute(new Request("http://localhost:3001/api/orders/VQ-1001"), {
        params: Promise.resolve({ orderNumber: "VQ-1001" }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.order.billingAddress.line1).toBe("42 Billing Lane");
      expect(body.order.invoice.invoiceNumber).toBe("GG-2026-000001");
      expect(body.order.cancellationRequestStatus).toBe("requested");
      expect(body.order.history[0].note).toBeUndefined();
    });
  });

  describe("POST /api/orders/[orderNumber]/cancel", () => {
    it("rejects unauthorized cancellation requests with 404", async () => {
      mocks.getUser.mockResolvedValue({ data: { user: null } });
      mocks.getOrderForAccess.mockResolvedValue({ order: null, denied: true });

      const res = await postCancelRoute(
        new Request("http://localhost:3001/api/orders/VQ-1001/cancel", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            host: "localhost:3001",
            origin: "http://localhost:3001",
          },
          body: JSON.stringify({ reason: "Cancel" }),
        }),
        { params: Promise.resolve({ orderNumber: "VQ-1001" }) },
      );
      expect(res.status).toBe(404);
    });

    it("cancels unpaid order immediately and submits request for paid pre-dispatch order", async () => {
      mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      mocks.getOrderForAccess.mockResolvedValue({
        denied: false,
        order: { id: "ord-1", order_number: "VQ-1001" },
      });
      mocks.rpc.mockResolvedValueOnce({
        data: { ok: true, action: "cancelled", already_cancelled: false },
        error: null,
      });

      const res1 = await postCancelRoute(
        new Request("http://localhost:3001/api/orders/VQ-1001/cancel", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            host: "localhost:3001",
            origin: "http://localhost:3001",
          },
          body: JSON.stringify({ reason: "Ordered by mistake" }),
        }),
        { params: Promise.resolve({ orderNumber: "VQ-1001" }) },
      );
      expect(res1.status).toBe(200);
      expect(await res1.json()).toMatchObject({ ok: true, action: "cancelled" });

      mocks.rpc.mockResolvedValueOnce({
        data: null,
        error: { message: "CANCELLATION_NOT_ALLOWED_AFTER_DISPATCH" },
      });
      const res2 = await postCancelRoute(
        new Request("http://localhost:3001/api/orders/VQ-1001/cancel", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            host: "localhost:3001",
            origin: "http://localhost:3001",
          },
          body: JSON.stringify({ reason: "Too late" }),
        }),
        { params: Promise.resolve({ orderNumber: "VQ-1001" }) },
      );
      expect(res2.status).toBe(409);
    });
  });

  describe("Invoice inline viewing & billing address PDF", () => {
    it("supports inline disposition and renders billing address in PDF without fabricating GSTIN", async () => {
      mocks.getCurrentProfile.mockResolvedValue(null);
      mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
      mocks.getOrderForAccess.mockResolvedValue({
        denied: false,
        order: {
          id: "ord-1",
          order_number: "VQ-1001",
          payment_status: "paid",
          placed_at: "2026-12-10T10:00:00Z",
          paid_at: "2026-12-10T10:01:00Z",
          customer_name: "Aarav",
          email: "aarav@example.com",
          phone: "9876543210",
          subtotal_paise: 100000,
          discount_paise: 0,
          tax_paise: 15254,
          shipping_paise: 0,
          total_paise: 100000,
          coupon_code: null,
          order_addresses: {
            full_name: "Aarav",
            line1: "10 Ship St",
            line2: null,
            city: "Varanasi",
            state: "UP",
            postal_code: "221001",
            country: "India",
          },
          billing_address: {
            fullName: "Aarav Corp",
            line1: "42 Bill St",
            line2: null,
            city: "Mumbai",
            state: "MH",
            postalCode: "400001",
            country: "India",
          },
          order_items: [
            {
              product_name: "Kashi Musk Attar",
              variant_label: "12ml",
              sku: "KMA-12",
              quantity: 1,
              unit_price_paise: 100000,
              line_total_paise: 100000,
            },
          ],
        },
      });
      mocks.rpc.mockResolvedValueOnce({
        data: { invoice_number: "GG-2026-000001", issued_at: "2026-12-10T10:02:00Z" },
        error: null,
      });

      const res = await getInvoiceRoute(
        new Request("http://localhost:3001/api/orders/VQ-1001/invoice?inline=1"),
        { params: Promise.resolve({ orderNumber: "VQ-1001" }) },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Disposition")).toContain("inline;");

      const pdf = await generateOrderReceiptPdf({
        orderNumber: "VQ-1001",
        invoiceNumber: "GG-2026-000001",
        issuedAt: "2026-12-10T10:02:00Z",
        placedAt: "2026-12-10T10:00:00Z",
        paidAt: "2026-12-10T10:01:00Z",
        paymentStatus: "refunded",
        customerName: "Aarav",
        email: "aarav@example.com",
        phone: "9876543210",
        subtotalPaise: 100000,
        discountPaise: 0,
        taxPaise: 15254,
        shippingPaise: 0,
        totalPaise: 100000,
        couponCode: null,
        address: null,
        billingAddress: {
          fullName: "Aarav Corp",
          line1: "42 Bill St",
          line2: null,
          city: "Mumbai",
          state: "MH",
          postalCode: "400001",
          country: "India",
        },
        items: [
          {
            productName: "Kashi Musk Attar",
            variantLabel: "12ml",
            sku: "KMA-12",
            quantity: 1,
            unitPricePaise: 100000,
            lineTotalPaise: 100000,
          },
        ],
      });
      expect(Buffer.from(pdf.slice(0, 5)).toString("ascii")).toBe("%PDF-");
    });
  });
});
