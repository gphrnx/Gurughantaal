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
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/19b4ef3b-9aaf-4f2d-83db-48b93f565fd3/scratch";

test.describe("Phase F6 — Order Management, Tracking & Invoice Live Verification", () => {
  test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");

  test("guest tracking, order confirmation, security checks, and unpaid cancellation (desktop + mobile)", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    const isMobile = testInfo.project.name === "mobile";
    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await admin
      .from("rate_limits")
      .delete()
      .in("scope", ["order_tracking", "order_cancellation"]);

    // Pick first active variant from existing 13 dev products
    const { data: variant } = await admin
      .from("product_variants")
      .select("id, sku, price_paise")
      .eq("active", true)
      .gt("stock_available", 2)
      .limit(1)
      .single();
    expect(variant).toBeTruthy();

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const guestSessionHash = createHash("sha256").update(`f6-sess-${Date.now()}`).digest("hex");
    const idemKey = `f6-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const guestEmail = `f6.guest.${Date.now()}@example.com`;

    const { data: created, error: createErr } = await admin.rpc("create_order", {
      p_idempotency_key: idemKey,
      p_user_id: null,
      p_guest_token_hash: tokenHash,
      p_customer: {
        name: "Aarav Guest",
        email: guestEmail,
        phone: "9876543210",
      },
      p_address: {
        fullName: "Aarav Guest",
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
      p_billing_address: {
        fullName: "Aarav Billing",
        phone: "9876543210",
        email: "billing.f6@example.com",
        line1: "100 Marine Drive",
        city: "Mumbai",
        state: "Maharashtra",
        postalCode: "400001",
      },
    });
    expect(createErr).toBeNull();
    const orderId = (created as { order_id: string }).order_id;
    const orderNumber = (created as { order_number: string }).order_number;

    try {
      // 1. Unauthorized access without token -> Order unavailable
      await page.goto(`/orders/${orderNumber}`);
      await expect(page.getByRole("heading", { name: "Order unavailable" })).toBeVisible();

      // 2. Invoice download for unpaid order with valid token -> 409
      const invRes = await page.request.get(
        `/api/orders/${encodeURIComponent(orderNumber)}/invoice?token=${encodeURIComponent(rawToken)}`,
      );
      expect(invRes.status()).toBe(409);

      // 3. Guest tracking with wrong email -> 404 alert, then valid email -> order timeline
      await page.goto("/track-order");
      await page.locator("#track-order").fill(orderNumber);
      await page.locator("#track-email").fill("wrong@example.com");
      await page.getByRole("button", { name: "Track Order" }).click();
      await expect(
        page.getByRole("alert").filter({ hasText: /No order matched those details/i }),
      ).toBeVisible();

      await page.locator("#track-email").fill(guestEmail);
      await page.getByRole("button", { name: "Track Order" }).click();
      await expect(page.getByText(`Order ${orderNumber}`)).toBeVisible();
      await expect(page.getByText("Awaiting confirmation")).toBeVisible();

      await page.screenshot({
        path: `${screenshotDir}/f6-track-order-${isMobile ? "mobile" : "desktop"}.png`,
        fullPage: true,
      });

      // 4. Guest order confirmation page with valid token -> delivery + billing address + timeline
      await page.goto(`/orders/${orderNumber}?token=${encodeURIComponent(rawToken)}`);
      await expect(page.getByRole("heading", { name: "Your order" })).toBeVisible();
      await expect(page.getByText("Delivery address")).toBeVisible();
      await expect(page.getByText("Billing address")).toBeVisible();
      await expect(page.getByText("100 Marine Drive")).toBeVisible();
      await expect(page.getByText("Timeline")).toBeVisible();

      await page.screenshot({
        path: `${screenshotDir}/f6-order-detail-${isMobile ? "mobile" : "desktop"}.png`,
        fullPage: true,
      });

      // 5. Customer cancels unpaid order -> releases stock reservation
      await page.getByRole("button", { name: "Cancel unpaid order" }).click();
      await page.locator("#cancel-reason-input").fill("Testing cancellation release");
      await page.getByRole("button", { name: "Confirm cancel" }).click();
      await expect(
        page.getByText(/Your unpaid order has been cancelled/i),
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(/Order cancelled/i).first()).toBeVisible();

      const { data: activeRes } = await admin
        .from("stock_reservations")
        .select("id")
        .eq("order_id", orderId)
        .eq("status", "active");
      expect(activeRes ?? []).toHaveLength(0);
    } finally {
      await admin.rpc("cancel_unpaid_order", { p_order_id: orderId, p_reason: "E2E cleanup" });
      await admin.from("inventory_movements").delete().eq("reference_id", orderId);
      await admin.from("audit_logs").delete().eq("entity_id", orderId);
      await admin.from("stock_reservations").delete().eq("order_id", orderId);
      await admin.from("order_items").delete().eq("order_id", orderId);
      await admin.from("order_addresses").delete().eq("order_id", orderId);
      await admin.from("order_status_history").delete().eq("order_id", orderId);
      await admin.from("checkout_idempotency").delete().eq("idempotency_key", idemKey);
      await admin.from("orders").delete().eq("id", orderId);
    }
  });

  test("admin order management: listing, filters, detail, billing address, audit log & cancellation", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Admin flow verified on desktop chromium");
    test.setTimeout(60_000);

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await admin
      .from("rate_limits")
      .delete()
      .in("scope", ["order_tracking", "order_cancellation"]);

    const tempAdminEmail = `f6-admin-${Date.now()}@example.com`;
    const tempAdminPass = `TestAdm#${Date.now()}!`;
    const { data: admUser, error: admErr } = await admin.auth.admin.createUser({
      email: tempAdminEmail,
      password: tempAdminPass,
      email_confirm: true,
      user_metadata: { full_name: "F6 Admin" },
    });
    expect(admErr).toBeNull();
    const adminUserId = admUser.user!.id;

    const { data: variant } = await admin
      .from("product_variants")
      .select("id")
      .eq("active", true)
      .gt("stock_available", 2)
      .limit(1)
      .single();

    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");
    const guestSessionHash = createHash("sha256").update(`f6-adm-sess-${Date.now()}`).digest("hex");
    const idemKey = `f6-adm-e2e-${Date.now()}`;

    const { data: created, error: createErr } = await admin.rpc("create_order", {
      p_idempotency_key: idemKey,
      p_user_id: null,
      p_guest_token_hash: tokenHash,
      p_customer: {
        name: "Rohan AdminTest",
        email: "rohan.admintest@example.com",
        phone: "9876543210",
      },
      p_address: {
        fullName: "Rohan AdminTest",
        phone: "9876543210",
        email: "rohan.admintest@example.com",
        line1: "12 Park Street",
        city: "Kolkata",
        state: "West Bengal",
        postalCode: "700016",
      },
      p_items: [{ variantId: variant!.id, quantity: 1 }],
      p_coupon_code: null,
      p_expected_total_paise: null,
      p_guest_session_hash: guestSessionHash,
      p_billing_address: {
        fullName: "Rohan Billing",
        phone: "9876543210",
        email: "rohan.billing@example.com",
        line1: "99 MG Road",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
      },
    });
    expect(createErr).toBeNull();
    const orderId = (created as { order_id: string }).order_id;
    const orderNumber = (created as { order_number: string }).order_number;

    try {
      await admin
        .from("profiles")
        .upsert({ id: adminUserId, email: tempAdminEmail, full_name: "F6 Admin" });
      await admin.from("user_roles").insert({ user_id: adminUserId, role: "admin" });

      await page.goto("/login?next=/admin/orders");
      await page.locator('input[type="email"]').fill(tempAdminEmail);
      await page.locator('input[type="password"]').fill(tempAdminPass);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await page.waitForURL("**/admin/orders**");

      // Search & filter in admin orders list
      await page.locator("#order-search").fill(orderNumber);
      await page.getByRole("button", { name: "Apply" }).click();
      await expect(page.getByRole("link", { name: orderNumber }).first()).toBeVisible();

      await page.screenshot({
        path: `${screenshotDir}/f6-admin-orders-desktop.png`,
        fullPage: true,
      });

      // Open order detail
      await page.getByRole("link", { name: orderNumber }).first().click();
      await page.waitForURL(`**/admin/orders/${orderNumber}**`);
      await expect(page.getByText("Billing address")).toBeVisible();
      await expect(page.getByText("99 MG Road")).toBeVisible();
      await expect(page.getByText("Activity & audit log")).toBeVisible();

      await page.screenshot({
        path: `${screenshotDir}/f6-admin-order-detail-desktop.png`,
        fullPage: true,
      });

      // Admin cancels unpaid order
      await page.locator("#cancel-reason").fill("Admin E2E cancel check");
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Cancel unpaid order" }).click();
      await page.waitForURL(`**/admin/orders/${orderNumber}?saved=cancelled**`);
      await expect(page.getByText(/Order cancelled\. Reserved stock/i)).toBeVisible();
      await expect(page.getByText("order.cancelled")).toBeVisible();
    } finally {
      await admin.rpc("cancel_unpaid_order", { p_order_id: orderId, p_reason: "E2E cleanup" });
      await admin.from("inventory_movements").delete().eq("reference_id", orderId);
      await admin.from("audit_logs").delete().eq("entity_id", orderId);
      await admin.from("stock_reservations").delete().eq("order_id", orderId);
      await admin.from("order_items").delete().eq("order_id", orderId);
      await admin.from("order_addresses").delete().eq("order_id", orderId);
      await admin.from("order_status_history").delete().eq("order_id", orderId);
      await admin.from("checkout_idempotency").delete().eq("idempotency_key", idemKey);
      await admin.from("orders").delete().eq("id", orderId);
      await admin.from("user_roles").delete().eq("user_id", adminUserId);
      await admin.from("profiles").delete().eq("id", adminUserId);
      await admin.auth.admin.deleteUser(adminUserId);
    }
  });
});
