import { describe, expect, it } from "vitest";
import { checkoutFormSchema, checkoutSchema } from "@/lib/validation/checkout";

const validAddress = {
  fullName: "Aarav Sharma",
  phone: "9876543210",
  email: "aarav@example.com",
  line1: "42 Connaught Place",
  line2: "Block B",
  landmark: "Near Central Park",
  city: "New Delhi",
  state: "Delhi",
  postalCode: "110001",
};

describe("Phase F5 — Checkout validation & billing address", () => {
  it("accepts valid guest checkout with billingSameAsShipping = true", () => {
    const res = checkoutSchema.safeParse({
      items: [{ variantId: "05dac415-1c32-483f-9d80-4905293651c4", quantity: 1 }],
      customerName: "Aarav Sharma",
      customerEmail: "aarav@example.com",
      customerPhone: "+91 9876543210",
      address: validAddress,
      billingSameAsShipping: true,
      consent: true,
      idempotencyKey: "co_1234567890abcdef",
      guestSessionId: "gs_1234567890abcdef",
      expectedTotalPaise: 32800,
    });
    expect(res.success).toBe(true);
  });

  it("requires billingAddress when billingSameAsShipping is false", () => {
    const invalid = checkoutFormSchema.safeParse({
      customerName: "Aarav Sharma",
      customerEmail: "aarav@example.com",
      customerPhone: "9876543210",
      address: validAddress,
      billingSameAsShipping: false,
      consent: true,
    });
    expect(invalid.success).toBe(false);

    const valid = checkoutFormSchema.safeParse({
      customerName: "Aarav Sharma",
      customerEmail: "aarav@example.com",
      customerPhone: "9876543210",
      address: validAddress,
      billingSameAsShipping: false,
      billingAddress: {
        ...validAddress,
        line1: "100 Marine Drive",
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "400001",
      },
      consent: true,
    });
    expect(valid.success).toBe(true);
  });

  it("rejects invalid email, phone, PIN, and unknown client fields", () => {
    const res = checkoutSchema.safeParse({
      items: [{ variantId: "05dac415-1c32-483f-9d80-4905293651c4", quantity: 1 }],
      customerName: "A",
      customerEmail: "bad-email",
      customerPhone: "12345",
      address: { ...validAddress, postalCode: "012345" },
      consent: true,
      idempotencyKey: "co_1234567890abcdef",
      shippingPaise: 0,
    });
    expect(res.success).toBe(false);
  });
});
