import { describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("server-only", () => ({}));

import { safeJsonLd, safeRedirectPath } from "@/lib/utils";
import { isSameOrigin } from "@/lib/security";
import { buildContentSecurityPolicy, createCspNonce } from "@/lib/security/csp";

describe("Phase F12 — Security Hardening Regression Suite", () => {
  it("escapes '<' in JSON-LD output to prevent script tag breakout", () => {
    const payload = {
      name: "Sandalwood </script><script>alert(1)</script>",
      price: 299,
    };
    const serialized = safeJsonLd(payload);
    expect(serialized).not.toContain("</script>");
    expect(serialized).toContain("\\u003c/script>");
    expect(JSON.parse(serialized)).toEqual(payload);
  });

  it("blocks open-redirect bypass patterns in safeRedirectPath", () => {
    expect(safeRedirectPath("//evil.com")).toBe("/account");
    expect(safeRedirectPath("/\\evil.com")).toBe("/account");
    expect(safeRedirectPath("/%2fevil.com")).toBe("/account");
    expect(safeRedirectPath("/%5cevil.com")).toBe("/account");
    expect(safeRedirectPath("https://evil.com")).toBe("/account");
    expect(safeRedirectPath("/account\nSet-Cookie: a=b")).toBe("/account");
    expect(safeRedirectPath("/account/orders?page=2")).toBe("/account/orders?page=2");
  });

  it("enforces same-origin checks against host and x-forwarded-host", () => {
    const sameOriginReq = new Request("https://gurughantaal.in/api/checkout", {
      method: "POST",
      headers: {
        origin: "https://gurughantaal.in",
        host: "gurughantaal.in",
      },
    });
    expect(isSameOrigin(sameOriginReq)).toBe(true);

    const forwardedMatchReq = new Request("http://internal:3000/api/checkout", {
      method: "POST",
      headers: {
        origin: "https://gurughantaal.in",
        host: "internal:3000",
        "x-forwarded-host": "gurughantaal.in",
      },
    });
    expect(isSameOrigin(forwardedMatchReq)).toBe(true);

    const crossOriginReq = new Request("https://gurughantaal.in/api/checkout", {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        host: "gurughantaal.in",
      },
    });
    expect(isSameOrigin(crossOriginReq)).toBe(false);

    const malformedOriginReq = new Request("https://gurughantaal.in/api/checkout", {
      method: "POST",
      headers: {
        origin: "not-a-valid-url",
        host: "gurughantaal.in",
      },
    });
    expect(isSameOrigin(malformedOriginReq)).toBe(false);
  });

  it("rejects invalid Razorpay webhook and payment signatures", async () => {
    vi.stubEnv("RAZORPAY_KEY_SECRET", "test_key_secret_123");
    vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "test_webhook_secret_456");

    const { verifyPaymentSignature, verifyWebhookSignature } = await import(
      "@/lib/payments/razorpay"
    );

    const validPaymentSig = createHmac("sha256", "test_key_secret_123")
      .update("order_123|pay_456")
      .digest("hex");
    expect(
      verifyPaymentSignature({
        orderId: "order_123",
        paymentId: "pay_456",
        signature: validPaymentSig,
      }),
    ).toBe(true);
    expect(
      verifyPaymentSignature({
        orderId: "order_123",
        paymentId: "pay_tampered",
        signature: validPaymentSig,
      }),
    ).toBe(false);

    const rawBody = JSON.stringify({ event: "payment.captured" });
    const validWebhookSig = createHmac("sha256", "test_webhook_secret_456")
      .update(rawBody)
      .digest("hex");
    expect(verifyWebhookSignature(rawBody, validWebhookSig)).toBe(true);
    expect(verifyWebhookSignature(`${rawBody} `, validWebhookSig)).toBe(false);
    expect(verifyWebhookSignature(rawBody, null)).toBe(false);

    vi.unstubAllEnvs();
  });

  it("generates unique CSP nonces and omits unsafe-inline from script-src", () => {
    const nonceA = createCspNonce();
    const nonceB = createCspNonce();
    expect(nonceA).not.toBe(nonceB);
    expect(nonceA.length).toBeGreaterThanOrEqual(16);

    const prodCsp = buildContentSecurityPolicy(nonceA, false);
    const scriptDirective = prodCsp
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("script-src "));
    expect(scriptDirective).toContain(`'nonce-${nonceA}'`);
    expect(scriptDirective).toContain("'strict-dynamic'");
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(scriptDirective).not.toContain("'unsafe-eval'");
    expect(prodCsp).toContain("upgrade-insecure-requests");

    const devCsp = buildContentSecurityPolicy(nonceB, true);
    expect(devCsp).toContain("'unsafe-eval'");
    expect(devCsp).not.toContain("upgrade-insecure-requests");
  });
});
