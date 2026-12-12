import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);
const screenshotDir =
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/22137f63-266d-4e9b-a223-dd98226de13a/scratch";

test.describe("Phase F5 — Complete Checkout Live Verification", () => {
  test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");

  test("guest checkout: validation, billing toggle, order summary images, safe payment initiation failure, and back-to-cart persistence", async ({
    page,
  }, testInfo) => {
    test.setTimeout(60_000);
    const isMobile = testInfo.project.name === "mobile";
    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const [{ count: ordersBefore }, { count: reservationsBefore }] = await Promise.all([
      admin.from("orders").select("id", { count: "exact", head: true }),
      admin.from("stock_reservations").select("id", { count: "exact", head: true }),
    ]);

    // Add Kasturi Sample 100g Pack (₹279) and go to /checkout
    await page.goto("/products/kasturi");
    await page.getByRole("button", { name: /Sample 100g Pack/i }).click();
    await page.getByRole("button", { name: "Add to Cart" }).first().click();
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Complete Your Order" })).toBeVisible();

    // Order summary shows product image, variant, quantity, and price
    const summaryAside = page.locator("aside");
    await expect(summaryAside.locator('img[alt="Kasturi"]')).toBeVisible();
    await expect(summaryAside.getByText("Sample 100g Pack × 1")).toBeVisible();
    await expect(summaryAside.getByText("₹279").first()).toBeVisible();

    // Wait for initial quote to finish loading
    await expect(page.getByRole("button", { name: /Pay Securely/i })).toBeEnabled();

    // Submit empty form -> validation errors appear
    await page.getByRole("button", { name: /Pay Securely/i }).click();
    await expect(page.getByText("Enter your full name.")).toBeVisible();
    await expect(page.getByText("Enter a valid email address.").first()).toBeVisible();
    await expect(page.getByText("Enter a valid Indian mobile number.").first()).toBeVisible();
    await expect(page.getByText("Please accept the terms and policies.")).toBeVisible();

    // Fill guest contact & delivery address (Delhi 110001 -> ₹49 shipping, ₹328 total)
    await page.locator("#customerName").fill("Aarav Sharma");
    await page.locator("#customerEmail").fill("aarav.guest@example.com");
    await page.locator("#customerPhone").fill("9876543210");
    await page.getByRole("button", { name: "Use contact details" }).click();
    await expect(page.locator("#fullName")).toHaveValue("Aarav Sharma");

    await page.locator("#line1").fill("42 Connaught Place");
    await page.locator("#postalCode").fill("110001");
    await page.locator("#city").fill("New Delhi");
    await page.locator("#state").selectOption("Delhi");
    await expect(summaryAside).toContainText("₹49");
    await expect(summaryAside).toContainText("₹328");

    // Toggle billing address different from shipping
    await page.getByLabel("Billing address same as delivery address").uncheck();
    await expect(page.locator("#billingFullName")).toBeVisible();
    await page.locator("#billingFullName").fill("Aarav Billing");
    await page.locator("#billingPhone").fill("9876543210");
    await page.locator("#billingEmail").fill("billing@example.com");
    await page.locator("#billingLine1").fill("100 Marine Drive");
    await page.locator("#billingPostalCode").fill("400001");
    await page.locator("#billingCity").fill("Mumbai");
    await page.locator("#billingState").selectOption("Maharashtra");

    await page.locator('input[type="checkbox"]').last().check();

    await page.screenshot({
      path: `${screenshotDir}/f5-checkout-guest-${isMobile ? "mobile" : "desktop"}.png`,
      fullPage: true,
    });

    // Click Pay Securely -> reaches /api/checkout and fails safely (503) without creating order or reservation
    await page.getByRole("button", { name: /Pay Securely/i }).click();
    await expect(
      page.getByRole("alert").filter({ hasText: /Online payments are not enabled yet/i }),
    ).toBeVisible();

    const [{ count: ordersAfter }, { count: reservationsAfter }] = await Promise.all([
      admin.from("orders").select("id", { count: "exact", head: true }),
      admin.from("stock_reservations").select("id", { count: "exact", head: true }),
    ]);
    expect(ordersAfter).toBe(ordersBefore);
    expect(reservationsAfter).toBe(reservationsBefore);

    // Navigate back to cart -> items & PIN persist
    await page.getByRole("link", { name: /Back to cart/i }).click();
    await expect(page).toHaveURL(/\/cart/);
    await expect(page.getByText("Kasturi")).toBeVisible();
    await expect(page.locator("#cart-pin")).toHaveValue("110001");

    if (isMobile) {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
    }
  });

  test("registered customer checkout: prefilled profile and saved address selection", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "Registered customer flow verified on desktop chromium");

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tempEmail = `f5-customer-${Date.now()}@example.com`;
    const tempPassword = `TestCust#${Date.now()}!`;
    const { data: userData, error: userErr } = await admin.auth.admin.createUser({
      email: tempEmail,
      password: tempPassword,
      email_confirm: true,
      user_metadata: { full_name: "Meera Nair" },
    });
    expect(userErr).toBeNull();
    const userId = userData.user!.id;

    try {
      const { error: profileErr } = await admin
        .from("profiles")
        .upsert({ id: userId, email: tempEmail, full_name: "Meera Nair", phone: "9811122233" });
      expect(profileErr).toBeNull();

      const { error: addrErr } = await admin.from("addresses").insert([
        {
          user_id: userId,
          label: "Home",
          recipient_name: "Meera Nair",
          phone: "9811122233",
          line1: "14 Indiranagar 100ft Rd",
          city: "Bengaluru",
          state: "Karnataka",
          postal_code: "560001",
          country: "India",
          is_default: true,
        },
        {
          user_id: userId,
          label: "Office",
          recipient_name: "Meera Work",
          phone: "9811122244",
          line1: "221B Nariman Point",
          city: "Mumbai",
          state: "Maharashtra",
          postal_code: "400001",
          country: "India",
          is_default: false,
        },
      ]);
      expect(addrErr).toBeNull();

      // Sign in via /login
      await page.goto("/login?next=/fragrances");
      await page.locator('input[type="email"]').fill(tempEmail);
      await page.locator('input[type="password"]').fill(tempPassword);
      await page.getByRole("button", { name: /Sign in/i }).click();
      await page.waitForURL((url) => url.pathname === "/fragrances", { timeout: 15_000 });

      // Add Kasturi Sample 100g Pack and go to /checkout
      await page.goto("/products/kasturi");
      await page.getByRole("button", { name: /Sample 100g Pack/i }).click();
      await page.getByRole("button", { name: "Add to Cart" }).first().click();
      await page.goto("/checkout");

      // Profile & default saved address pre-filled (Karnataka 560001 -> ₹79 shipping)
      await expect(page.locator("#customerName")).toHaveValue("Meera Nair");
      await expect(page.locator("#customerEmail")).toHaveValue(tempEmail);
      await expect(page.locator("#postalCode")).toHaveValue("560001");
      await expect(page.locator("aside")).toContainText("₹79");

      // Switch to Office saved address (Mumbai 400001 -> ₹59 weight-based shipping)
      await page.getByRole("button", { name: /Meera Work · Office/i }).click();
      await expect(page.locator("#postalCode")).toHaveValue("400001");
      await expect(page.locator("aside")).toContainText("₹59");

      await page.screenshot({
        path: `${screenshotDir}/f5-checkout-registered.png`,
        fullPage: true,
      });
    } finally {
      await admin.from("addresses").delete().eq("user_id", userId);
      await admin.from("profiles").delete().eq("id", userId);
      await admin.auth.admin.deleteUser(userId);
    }
  });
});
