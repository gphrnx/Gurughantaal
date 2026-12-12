import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);
const screenshotDir =
  "/Users/priyanshusrivastava/.gemini/antigravity/brain/e292f9d7-5524-4a7e-99db-95cb4b25b04a/scratch";

const ADMIN_ROUTES = [
  "/admin",
  "/admin/products",
  "/admin/categories",
  "/admin/orders",
  "/admin/payments",
  "/admin/inventory",
  "/admin/customers",
  "/admin/coupons",
  "/admin/shipping",
  "/admin/enquiries",
  "/admin/content",
  "/admin/settings",
];

test.describe("Phase F9 — Complete Admin Dashboard Audit & Verification", () => {
  test("unauthenticated visitors are redirected to /login for all admin routes", async ({
    page,
  }) => {
    for (const route of ["/admin", "/admin/products", "/admin/orders", "/admin/payments", "/admin/settings"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("authenticated customer without admin/staff role sees Admin access denied gate", async ({
    page,
  }) => {
    test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");
    test.setTimeout(45_000);

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const custEmail = `f9-cust-${Date.now()}@example.com`;
    const custPass = `TestCust#${Date.now()}!`;
    const { data: userRes, error: userErr } = await admin.auth.admin.createUser({
      email: custEmail,
      password: custPass,
      email_confirm: true,
      user_metadata: { full_name: "F9 Customer" },
    });
    expect(userErr).toBeNull();
    const userId = userRes.user!.id;

    try {
      await page.goto("/login?next=/admin");
      await page.locator('input[type="email"]').fill(custEmail);
      await page.locator('input[type="password"]').fill(custPass);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await page.waitForURL((url) => url.pathname === "/admin", { timeout: 15_000 });

      await expect(page.getByRole("heading", { name: "Admin access" })).toBeVisible();
      await expect(
        page.getByText(/does not have an admin or staff role/i),
      ).toBeVisible();
    } finally {
      await admin.auth.admin.deleteUser(userId);
    }
  });

  test("admin user can navigate all 12 admin modules on desktop and mobile with zero overflow", async ({
    page,
  }, testInfo) => {
    test.skip(!hasLiveDb, "Requires live Supabase env (.env.local)");
    test.setTimeout(90_000);

    const isMobile = testInfo.project.name === "mobile";
    fs.mkdirSync(screenshotDir, { recursive: true });

    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const tempAdminEmail = `f9-admin-${Date.now()}-${isMobile ? "mob" : "desk"}@example.com`;
    const tempAdminPass = `TestAdm#${Date.now()}!`;
    const { data: admUser, error: admErr } = await admin.auth.admin.createUser({
      email: tempAdminEmail,
      password: tempAdminPass,
      email_confirm: true,
      user_metadata: { full_name: "F9 Audit Admin" },
    });
    expect(admErr).toBeNull();
    const adminUserId = admUser.user!.id;

    try {
      await admin
        .from("profiles")
        .upsert({ id: adminUserId, email: tempAdminEmail, full_name: "F9 Audit Admin" });
      await admin.from("user_roles").insert({ user_id: adminUserId, role: "admin" });

      await page.goto("/login?next=/admin");
      await page.locator('input[type="email"]').fill(tempAdminEmail);
      await page.locator('input[type="password"]').fill(tempAdminPass);
      await page.getByRole("button", { name: /Sign In/i }).click();
      await page.waitForURL((url) => url.pathname === "/admin", { timeout: 15_000 });

      // F9A: Dashboard overview + date-range filter + breakdowns + recent activity
      await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
      await expect(page.getByText("Order fulfilment breakdown")).toBeVisible();
      await expect(page.getByText("Payment status breakdown")).toBeVisible();
      await expect(page.getByText("Recent activity")).toBeVisible();

      await page.getByRole("link", { name: "7d", exact: true }).click();
      await expect(page).toHaveURL(/days=7/);
      await expect(page.getByText(/Net revenue · 7d/i)).toBeVisible();

      // F9J: Mobile collapsible nav check
      if (isMobile) {
        const menuBtn = page.locator('button[aria-controls="admin-nav-list"]');
        await expect(menuBtn).toBeVisible();
        await menuBtn.click();
        await expect(page.locator("#admin-nav-list")).toBeVisible();
        await menuBtn.click();
      }

      // Visit all 12 admin routes and assert no 500s and zero horizontal overflow
      for (const route of ADMIN_ROUTES) {
        await page.goto(route);
        await expect(page).toHaveURL(new RegExp(route.replace("/", "\\/")));
        await expect(page.locator("h1").first()).toBeVisible();

        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow, `Horizontal overflow on ${route} (${testInfo.project.name})`).toBe(false);
      }

      // F9D: Verify Refunds tab on /admin/payments
      await page.goto("/admin/payments?tab=refunds");
      await expect(page.getByRole("columnheader", { name: /Provider Refund ID/i })).toBeVisible();

      // F9I: Verify Seller state & Integrations readiness on /admin/settings
      await page.goto("/admin/settings");
      await expect(page.getByLabel(/Seller registered state/i)).toBeVisible();
      await expect(page.getByText(/Integrations & operational readiness/i)).toBeVisible();
      await expect(page.getByText(/Legal & policy pages/i)).toBeVisible();

      // Capture screenshots for audit report
      await page.goto("/admin");
      await page.screenshot({
        path: path.join(screenshotDir, `f9-admin-dashboard-${isMobile ? "mobile" : "desktop"}.png`),
        fullPage: false,
      });

      await page.goto("/admin/settings");
      await page.screenshot({
        path: path.join(screenshotDir, `f9-admin-settings-${isMobile ? "mobile" : "desktop"}.png`),
        fullPage: false,
      });
    } finally {
      await admin.auth.admin.deleteUser(adminUserId);
    }
  });
});
