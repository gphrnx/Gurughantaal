import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomBytes } from "node:crypto";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);
const screenshotDir =
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/d3e3a27f-1e89-433c-9896-28134430c88d/scratch";

test.describe("Phase F7 — Payments & Notifications Live Verification", () => {
  test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");

  test("customer payment/refund visibility, API security, and mobile responsiveness", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    const isMobile = testInfo.project.name === "mobile";
    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: variant } = await admin
      .from("product_variants")
      .select("id, price_paise")
      .eq("active", true)
      .gt("stock_available", 2)
      .limit(1)
      .single();
    expect(variant).toBeTruthy();

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const guestSessionHash = createHash("sha256").update(`f7-sess-${Date.now()}`).digest("hex");
    const idemKey = `f7-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const guestEmail = `f7.guest.${Date.now()}@example.com`;

    const { data: created, error: createErr } = await admin.rpc("create_order", {
      p_idempotency_key: idemKey,
      p_user_id: null,
      p_guest_token_hash: tokenHash,
      p_customer: {
        name: "Kavita Guest",
        email: guestEmail,
        phone: "9876543210",
      },
      p_address: {
        fullName: "Kavita Guest",
        phone: "9876543210",
        email: guestEmail,
        line1: "42 Connaught Place",
        city: "New Delhi",
        state: "Delhi",
        postalCode: "110001",
      },
      p_items: [{ variantId: variant!.id, quantity: 1 }],
      p_coupon_code: null,
      p_expected_total_paise: null,
      p_guest_session_hash: guestSessionHash,
      p_billing_address: null,
    });
    expect(createErr).toBeNull();
    const orderId = (created as { order_id: string }).order_id;
    const orderNumber = (created as { order_number: string }).order_number;

    try {
      // 1. Insert a synthetic test-mode payment + refund + notification log to verify customer & API visibility
      const { data: orderRow } = await admin
        .from("orders")
        .select("total_paise")
        .eq("id", orderId)
        .single();
      const totalPaise = orderRow!.total_paise;

      const { data: paymentRow, error: payErr } = await admin
        .from("payments")
        .insert({
          order_id: orderId,
          provider: "razorpay",
          provider_order_id: `order_f7_test_${Date.now()}`,
          provider_payment_id: `pay_f7_test_${Date.now()}`,
          amount_paise: totalPaise,
          currency: "INR",
          status: "partially_refunded",
          method: "upi",
          captured: true,
          signature_verified: true,
          signature_verified_at: new Date().toISOString(),
          captured_at: new Date().toISOString(),
        })
        .select("id, provider_order_id, provider_payment_id")
        .single();
      expect(payErr).toBeNull();

      await admin
        .from("orders")
        .update({
          payment_status: "partially_refunded",
          fulfilment_status: "confirmed",
          paid_at: new Date().toISOString(),
        })
        .eq("id", orderId);

      const partialRefundPaise = Math.max(100, Math.floor(totalPaise / 2));
      const { error: rfndErr } = await admin.from("refunds").insert({
        order_id: orderId,
        payment_id: paymentRow!.id,
        provider_refund_id: `rfnd_f7_test_${Date.now()}`,
        amount_paise: partialRefundPaise,
        status: "processed",
        operation_state: "processed",
        reason: "Partial test refund",
        processed_at: new Date().toISOString(),
      });
      expect(rfndErr).toBeNull();

      // 2. Customer order detail shows Partially refunded badge & Refund section
      await page.goto(`/orders/${orderNumber}?token=${encodeURIComponent(rawToken)}`);
      await expect(page.getByText("Partially refunded")).toBeVisible();
      await expect(page.getByRole("region", { name: "Refund status" })).toBeVisible();
      await expect(page.getByText("Partial test refund")).toBeVisible();

      // Check no horizontal overflow on desktop/mobile
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 2,
      );
      expect(hasOverflow).toBe(false);

      await page.screenshot({
        path: `${screenshotDir}/f7-customer-order-${isMobile ? "mobile" : "desktop"}.png`,
        fullPage: true,
      });

      // 3. Unauthenticated / invalid webhook & reconcile calls are rejected
      const whRes = await page.request.post("/api/payments/razorpay/webhook", {
        headers: { "x-razorpay-signature": "invalid_sig" },
        data: { event: "payment.captured" },
      });
      expect([400, 503]).toContain(whRes.status());

      const recRes = await page.request.post("/api/internal/reconcile-payments", {
        headers: { authorization: "Bearer wrong_secret" },
      });
      expect(recRes.status()).toBe(401);
    } finally {
      await admin.from("refunds").delete().eq("order_id", orderId);
      await admin.from("payments").delete().eq("order_id", orderId);
      await admin.from("stock_reservations").delete().eq("order_id", orderId);
      await admin.from("order_status_history").delete().eq("order_id", orderId);
      await admin.from("order_addresses").delete().eq("order_id", orderId);
      await admin.from("order_items").delete().eq("order_id", orderId);
      await admin.from("orders").delete().eq("id", orderId);
    }
  });

  test("admin payments, webhooks, and notification logs console", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Admin payments console verified on desktop");
    test.setTimeout(60_000);

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tempAdminEmail = `f7-admin-${Date.now()}@example.com`;
    const tempAdminPass = `TestAdm#${Date.now()}!`;
    const { data: admUser, error: admErr } = await admin.auth.admin.createUser({
      email: tempAdminEmail,
      password: tempAdminPass,
      email_confirm: true,
      user_metadata: { full_name: "F7 Admin" },
    });
    expect(admErr).toBeNull();
    const adminUserId = admUser.user!.id;

    try {
      await admin
        .from("profiles")
        .upsert({ id: adminUserId, email: tempAdminEmail, full_name: "F7 Admin" });
      await admin.from("user_roles").insert({ user_id: adminUserId, role: "admin" });

      await page.goto("/login?next=/admin/payments");
      await page.locator('input[type="email"]').fill(tempAdminEmail);
      await page.locator('input[type="password"]').fill(tempAdminPass);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await page.waitForURL((url) => url.pathname === "/admin/payments", { timeout: 15_000 });

      await expect(page.getByRole("heading", { name: /Payments & Notifications/i })).toBeVisible();
      await page.screenshot({
        path: `${screenshotDir}/f7-admin-payments-desktop.png`,
        fullPage: true,
      });

      await page.getByRole("link", { name: /Webhook Events/i }).click();
      await page.waitForURL("**tab=webhooks**");
      await expect(page.getByRole("columnheader", { name: "Signature" })).toBeVisible();

      await page.getByRole("link", { name: /Email Logs/i }).click();
      await page.waitForURL("**tab=notifications**");
      await expect(page.getByRole("columnheader", { name: "Template" })).toBeVisible();
      await page.screenshot({
        path: `${screenshotDir}/f7-admin-notifications-desktop.png`,
        fullPage: true,
      });
    } finally {
      await admin.from("user_roles").delete().eq("user_id", adminUserId);
      await admin.from("profiles").delete().eq("id", adminUserId);
      await admin.auth.admin.deleteUser(adminUserId);
    }
  });
});
