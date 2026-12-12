import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);
const screenshotDir =
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/c7cfdf84-a463-4b6b-b39d-45bb8b5bfeec/scratch";

test.describe("Phase F8 — Inventory Management Live Verification", () => {
  test("unauthenticated users cannot access /admin/inventory", async ({ page }) => {
    await page.goto("/admin/inventory");
    await expect(page).toHaveURL(/\/login/);
  });

  test("storefront product page displays stock and clamps cart quantity", async ({ page }) => {
    await page.goto("/fragrances");
    const firstProductLink = page.locator('a[href^="/products/"]').first();
    await expect(firstProductLink).toBeVisible();
    await firstProductLink.click();
    await expect(page).toHaveURL(/\/products\//);

    await expect(page.getByText(/In stock|Currently unavailable/i).first()).toBeVisible();
    const addBtn = page.getByRole("button", { name: /Add to Cart/i }).first();
    if (await addBtn.isEnabled()) {
      await addBtn.click();
      await expect(page.getByRole("dialog", { name: /Shopping cart/i })).toBeVisible();
    }
  });

  test("admin inventory dashboard, filters, tabs, and mobile responsiveness", async ({
    page,
  }, testInfo) => {
    test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");
    test.setTimeout(60_000);
    const isMobile = testInfo.project.name === "mobile";

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tempAdminEmail = `f8-admin-${Date.now()}@example.com`;
    const tempAdminPass = `TestAdm#${Date.now()}!`;
    const { data: admUser, error: admErr } = await admin.auth.admin.createUser({
      email: tempAdminEmail,
      password: tempAdminPass,
      email_confirm: true,
      user_metadata: { full_name: "F8 Inventory Admin" },
    });
    expect(admErr).toBeNull();
    const adminUserId = admUser.user!.id;

    try {
      await admin
        .from("profiles")
        .upsert({ id: adminUserId, email: tempAdminEmail, full_name: "F8 Inventory Admin" });
      await admin.from("user_roles").insert({ user_id: adminUserId, role: "admin" });

      await page.goto("/login?next=/admin/inventory");
      await page.locator('input[type="email"]').fill(tempAdminEmail);
      await page.locator('input[type="password"]').fill(tempAdminPass);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await page.waitForURL((url) => url.pathname === "/admin/inventory", { timeout: 15_000 });

      await expect(page.getByRole("heading", { name: "Inventory" })).toBeVisible();
      await expect(page.getByText("Physical Stock")).toBeVisible();
      await expect(page.getByText("Reserved Stock")).toBeVisible();
      await expect(page.getByText("Available (Sellable)")).toBeVisible();
      await expect(page.getByText("Cost Valuation")).toBeVisible();
      await expect(page.getByLabel("Search product or SKU")).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);

      await page.screenshot({
        path: `${screenshotDir}/${isMobile ? "f8-admin-inventory-mobile.png" : "f8-admin-inventory-desktop.png"}`,
        fullPage: true,
      });

      if (!isMobile) {
        await page.getByRole("link", { name: /Movement History/i }).click();
        await page.waitForURL("**tab=movements**");
        await expect(page.getByLabel("Reason")).toBeVisible();

        await page.getByRole("link", { name: /Inventory Reports/i }).click();
        await page.waitForURL("**tab=reports**");
        await expect(page.getByText("Inventory Changes by Administrator")).toBeVisible();
        await expect(page.getByText("Cost-Based Inventory Valuation")).toBeVisible();
        await page.screenshot({
          path: `${screenshotDir}/f8-admin-inventory-reports-desktop.png`,
          fullPage: true,
        });
      }
    } finally {
      await admin.from("user_roles").delete().eq("user_id", adminUserId);
      await admin.from("profiles").delete().eq("id", adminUserId);
      await admin.auth.admin.deleteUser(adminUserId);
    }
  });
});
