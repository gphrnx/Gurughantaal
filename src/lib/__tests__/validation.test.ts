import { describe, expect, it } from "vitest";
import {
  cartInputSchema,
  checkoutFormSchema,
  checkoutSchema,
  paymentVerifySchema,
  trackOrderSchema,
} from "@/lib/validation/checkout";

const validAddress = {
  fullName: "Asha Rao",
  phone: "9876543210",
  email: "asha@example.com",
  line1: "12 Temple Street",
  line2: "",
  landmark: "",
  city: "Bengaluru",
  state: "Karnataka",
  postalCode: "560001",
};

const validCheckout = {
  items: [{ variantId: "11111111-1111-4111-8111-111111111111", quantity: 2 }],
  couponCode: null,
  customerName: "Asha Rao",
  customerEmail: "asha@example.com",
  customerPhone: "9876543210",
  note: "",
  address: validAddress,
  consent: true,
  idempotencyKey: "co_1234567890abcdef",
};

describe("cartInputSchema", () => {
  it("accepts a valid cart", () => {
    expect(cartInputSchema.safeParse(validCheckout).success).toBe(true);
  });

  it("rejects a non-UUID variant", () => {
    const result = cartInputSchema.safeParse({
      items: [{ variantId: "preview-sandalwood", quantity: 1 }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects zero quantities", () => {
    const result = cartInputSchema.safeParse({
      items: [{ variantId: "11111111-1111-4111-8111-111111111111", quantity: 0 }],
    });
    expect(result.success).toBe(false);
  });
});

describe("checkoutSchema", () => {
  it("accepts a complete checkout payload", () => {
    expect(checkoutSchema.safeParse(validCheckout).success).toBe(true);
  });

  it("rejects a non-Indian mobile number", () => {
    const result = checkoutSchema.safeParse({ ...validCheckout, customerPhone: "12345" });
    expect(result.success).toBe(false);
  });

  it("rejects an invalid PIN code", () => {
    const result = checkoutSchema.safeParse({
      ...validCheckout,
      address: { ...validAddress, postalCode: "012345" },
    });
    expect(result.success).toBe(false);
  });

  it("requires consent", () => {
    const result = checkoutSchema.safeParse({ ...validCheckout, consent: false });
    expect(result.success).toBe(false);
  });

  it("rejects unknown fields", () => {
    const result = checkoutSchema.safeParse({ ...validCheckout, admin: true });
    expect(result.success).toBe(false);
  });
});

describe("checkoutFormSchema", () => {
  it("accepts the browser form shape", () => {
    const { items: _items, couponCode: _coupon, idempotencyKey: _key, ...form } = validCheckout;
    void _items;
    void _coupon;
    void _key;
    expect(checkoutFormSchema.safeParse(form).success).toBe(true);
  });
});

describe("paymentVerifySchema", () => {
  it("accepts a signed payment response", () => {
    expect(
      paymentVerifySchema.safeParse({
        razorpayOrderId: "order_ABC123",
        razorpayPaymentId: "pay_ABC123",
        razorpaySignature: "a".repeat(64),
        orderNumber: "VQ-20261204-000001",
      }).success,
    ).toBe(true);
  });

  it("rejects a short signature", () => {
    expect(
      paymentVerifySchema.safeParse({
        razorpayOrderId: "order_ABC123",
        razorpayPaymentId: "pay_ABC123",
        razorpaySignature: "short",
        orderNumber: "VQ-20261204-000001",
      }).success,
    ).toBe(false);
  });
});

describe("trackOrderSchema", () => {
  it("normalises the email address", () => {
    const result = trackOrderSchema.parse({
      orderNumber: "VQ-20261204-000001",
      email: "  ASHA@Example.com ",
    });
    expect(result.email).toBe("asha@example.com");
  });
});
