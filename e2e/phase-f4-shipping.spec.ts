import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);
const screenshotDir =
  process.env.F4_SCREENSHOT_DIR ||
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/02100b37-0bec-4534-a6c1-5f91285ef618/scratch";

test.describe("Phase F4 — Shipping & Delivery Live Verification", () => {
  test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");

  test("product PIN checker, cart zones/weight/threshold/coupon, and checkout recalculation", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    const isMobile = testInfo.project.name === "mobile";
    const suffix = testInfo.project.name.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const couponCode = `F4SHIP80_${suffix}`;
    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    await admin.from("coupons").upsert(
      {
        code: couponCode,
        description: "F4 test flat 80 off",
        discount_type: "fixed",
        discount_value: 8000,
        minimum_order_paise: 0,
        max_discount_paise: null,
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
        usage_limit: null,
        usage_count: 0,
        per_customer_limit: 5,
        active: true,
      },
      { onConflict: "code" },
    );

    try {
      // 1. Product page PIN checker
      await page.goto("/products/kasturi");
      await expect(page.getByRole("heading", { name: "Kasturi" })).toBeVisible();

      const pinInput = page.locator("#pin-check");
      const checkBtn = page.locator("form").filter({ has: pinInput }).getByRole("button", { name: "Check" });

      await pinInput.fill("012345");
      await checkBtn.click();
      await expect(page.getByText("Enter a valid six-digit Indian PIN code.")).toBeVisible();

      await pinInput.fill("744101");
      await checkBtn.click();
      await expect(page.getByText(/Delivery is currently unavailable for PIN code 744101/)).toBeVisible();

      await pinInput.fill("737101");
      await checkBtn.click();
      await expect(page.getByText(/Delivery is not available for PIN code 737101/)).toBeVisible();

      await pinInput.fill("110001");
      await checkBtn.click();
      await expect(page.getByText(/Delivery available to 110001 \(Delhi NCR \(Sample Dev - Flat\)/)).toBeVisible();
      await expect(page.getByText(/Shipping ₹49 · Free above ₹499/)).toBeVisible();

      await pinInput.fill("400001");
      await checkBtn.click();
      await expect(page.getByText(/Delivery available to 400001 \(Maharashtra & Gujarat \(Sample Dev - Weight\)/)).toBeVisible();
      await expect(page.getByText(/Shipping from ₹59/)).toBeVisible();

      if (!isMobile) {
        await page.screenshot({ path: `${screenshotDir}/f4-product-pin-desktop.png` });
      }

      // 2. Add Sample 100g Pack (₹279, 100g) and test Cart
      await page.getByRole("button", { name: /Sample 100g Pack/i }).click();
      await page.getByRole("button", { name: "Add to Cart" }).first().click();
      await page.goto("/cart");
      await expect(page.getByRole("heading", { name: "Shopping Cart" })).toBeVisible();

      // Clear any pre-filled PIN first or test Delhi 110001
      const cartPin = page.locator("#cart-pin");
      const cartCheckBtn = page.locator("form").filter({ has: cartPin }).getByRole("button", { name: "Check" });

      await cartPin.fill("110001");
      await cartCheckBtn.click();
      await expect(page.getByText("Shipping (Delhi NCR (Sample Dev - Flat))")).toBeVisible();
      await expect(page.getByText("Add ₹220 more for free shipping")).toBeVisible();
      await expect(page.locator("dl")).toContainText("₹49");
      await expect(page.locator("dl")).toContainText("₹328");

      // Increase qty to 2 -> ₹558 >= ₹499 -> Free shipping
      await page.getByRole("button", { name: /Increase quantity of Kasturi/i }).click();
      await expect(page.getByText("You qualify for free shipping!")).toBeVisible();
      await expect(page.locator("dl")).toContainText("Free");
      await expect(page.locator("dl")).toContainText("₹558");

      // Apply ₹80 coupon -> ₹478 < ₹499 -> Shipping recalculates back to ₹49!
      await page.locator("#coupon").fill(couponCode);
      await page.getByRole("button", { name: "Apply" }).click();
      await expect(page.getByText(`Coupon discount (${couponCode})`)).toBeVisible();
      await expect(page.getByText("Add ₹21 more for free shipping")).toBeVisible();
      await expect(page.locator("dl")).toContainText("₹49");
      await expect(page.locator("dl")).toContainText("₹527");

      // Remove coupon
      await page.getByRole("button", { name: new RegExp(`Remove coupon ${couponCode}`) }).click();
      await expect(page.getByText("You qualify for free shipping!")).toBeVisible();

      // Test Weight-based shipping (400001, Maharashtra: qty 2 = 200g -> ₹59 + ₹25 = ₹84)
      await cartPin.fill("400001");
      await cartCheckBtn.click();
      await expect(page.getByText("Shipping (Maharashtra & Gujarat (Sample Dev - Weight))")).toBeVisible();
      await expect(page.locator("dl")).toContainText("₹84");
      await expect(page.locator("dl")).toContainText("₹642");

      // Test Karnataka 560001 (qty 1 -> ₹79)
      await page.getByRole("button", { name: /Decrease quantity of Kasturi/i }).click();
      await cartPin.fill("560001");
      await cartCheckBtn.click();
      await expect(page.getByText("Shipping (Pan-India Metro & Major States (Sample Dev))")).toBeVisible();
      await expect(page.locator("dl")).toContainText("₹79");
      await expect(page.locator("dl")).toContainText("₹358");

      await page.screenshot({
        path: `${screenshotDir}/f4-cart-${isMobile ? "mobile" : "desktop"}.png`,
      });

      // Test non-serviceable PIN blocks checkout on cart
      await cartPin.fill("744101");
      await cartCheckBtn.click();
      await expect(page.getByRole("button", { name: /Resolve Delivery Issues to Checkout/i })).toBeDisabled();

      // Switch back to 110001 and go to checkout
      await cartPin.fill("110001");
      await cartCheckBtn.click();
      await expect(page.getByRole("link", { name: /Proceed to Checkout/i })).toBeVisible();
      await page.getByRole("link", { name: /Proceed to Checkout/i }).click();
      await expect(page).toHaveURL(/\/checkout/);

      // 3. Checkout auto-recalculation
      await expect(page.locator("#postalCode")).toHaveValue("110001");
      await expect(page.locator("dl")).toContainText("₹49");
      await expect(page.locator("dl")).toContainText("₹328");

      // Change PIN to 400001 -> recalculates to ₹59 (1x100g)
      await page.locator("#postalCode").fill("400001");
      await page.locator("#state").selectOption("Maharashtra");
      await expect(page.getByText("Shipping (Maharashtra & Gujarat (Sample Dev - Weight))")).toBeVisible();
      await expect(page.locator("dl")).toContainText("₹59");
      await expect(page.locator("dl")).toContainText("₹338");

      await page.screenshot({
        path: `${screenshotDir}/f4-checkout-${isMobile ? "mobile" : "desktop"}.png`,
      });

      // Change PIN to blocked 744101 -> blocks checkout
      await page.locator("#postalCode").fill("744101");
      await expect(page.getByText(/Delivery is currently unavailable for PIN code 744101/)).toBeVisible();
      await expect(page.getByRole("button", { name: /Pay Securely/i })).toBeDisabled();

      if (isMobile) {
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow).toBe(false);
      }
    } finally {
      await admin.from("coupons").delete().eq("code", couponCode);
    }
  });

  test("admin shipping management CRUD and storefront reflection", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Admin CRUD verified on desktop chromium");

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tempEmail = `f4-admin-${Date.now()}@example.com`;
    const tempPassword = `TestAdmin#${Date.now()}!`;
    const zoneName = `F4 Test Zone ${Date.now()}`;

    const { data: userData, error: userErr } = await admin.auth.admin.createUser({
      email: tempEmail,
      password: tempPassword,
      email_confirm: true,
    });
    expect(userErr).toBeNull();
    const userId = userData.user!.id;

    try {
      await admin.from("user_roles").insert({ user_id: userId, role: "admin" });

      // Log in via /login
      await page.goto("/login?next=/admin/shipping");
      await page.locator('input[type="email"]').fill(tempEmail);
      await page.locator('input[type="password"]').fill(tempPassword);
      await page.getByRole("button", { name: /Sign in/i }).click();
      await expect(page).toHaveURL(/\/admin\/shipping/, { timeout: 15000 });
      await expect(page.getByRole("heading", { name: /Shipping & Delivery Zones/i })).toBeVisible();

      // Create a new zone covering Sikkim (737101)
      await page.locator("#zone-name").fill(zoneName);
      await page.locator("#zone-priority").fill("5");
      await page.locator("#zone-pincodes").fill("737101");
      await page.locator("#zone-flat-charge").fill("99");
      await page.locator("#zone-est-days").fill("5–7 business days (est.)");
      await page.getByRole("button", { name: "Create shipping zone" }).click();

      await expect(page.getByText("Shipping configuration saved.")).toBeVisible();
      await expect(page.getByText(zoneName)).toBeVisible();

      await page.screenshot({ path: `${screenshotDir}/f4-admin-shipping.png`, fullPage: true });

      // Verify on storefront product page that 737101 is now serviceable!
      await page.goto("/products/kasturi");
      await page.locator("#pin-check").fill("737101");
      await page.locator("form").filter({ has: page.locator("#pin-check") }).getByRole("button", { name: "Check" }).click();
      await expect(page.getByText(new RegExp(`Delivery available to 737101 \\(${zoneName}`))).toBeVisible();
      await expect(page.getByText(/Shipping ₹99/)).toBeVisible();

      // Return to admin, deactivate, and delete the test zone
      await page.goto("/admin/shipping");
      const zoneCard = page.locator("div.rounded-xl").filter({ hasText: zoneName }).first();
      await zoneCard.getByRole("button", { name: "Deactivate" }).click();
      await expect(page.getByText("Shipping configuration saved.")).toBeVisible();

      const deactivatedCard = page.locator("div.rounded-xl").filter({ hasText: zoneName }).first();
      await deactivatedCard.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText("Shipping configuration saved.")).toBeVisible();
    } finally {
      await admin.from("shipping_zones").delete().eq("name", zoneName);
      await admin.from("user_roles").delete().eq("user_id", userId);
      await admin.auth.admin.deleteUser(userId);
    }
  });
});
