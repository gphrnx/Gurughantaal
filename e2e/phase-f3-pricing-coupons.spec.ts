import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "node:path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const hasLiveDb = Boolean(supabaseUrl && serviceRoleKey);

function buildTestCoupons(suffix: string) {
  return [
    {
      code: `F3TEST10_${suffix}`,
      description: "F3 test 10% off min 200 max 50",
      discount_type: "percentage",
      discount_value: 1000,
      minimum_order_paise: 20000,
      max_discount_paise: 5000,
      starts_at: new Date(Date.now() - 3600_000).toISOString(),
      expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
      usage_limit: 50,
      usage_count: 0,
      per_customer_limit: 2,
      active: true,
    },
    {
      code: `F3FLAT30_${suffix}`,
      description: "F3 test flat 30 off",
      discount_type: "fixed",
      discount_value: 3000,
      minimum_order_paise: 0,
      max_discount_paise: null,
      starts_at: new Date(Date.now() - 3600_000).toISOString(),
      expires_at: new Date(Date.now() + 7 * 86400_000).toISOString(),
      usage_limit: null,
      usage_count: 0,
      per_customer_limit: 2,
      active: true,
    },
    {
      code: `F3EXPIRED_${suffix}`,
      description: "F3 test expired coupon",
      discount_type: "percentage",
      discount_value: 1500,
      minimum_order_paise: 0,
      max_discount_paise: null,
      starts_at: new Date(Date.now() - 10 * 86400_000).toISOString(),
      expires_at: new Date(Date.now() - 3600_000).toISOString(),
      usage_limit: null,
      usage_count: 0,
      per_customer_limit: 1,
      active: true,
    },
    {
      code: `F3INACTIVE_${suffix}`,
      description: "F3 test inactive coupon",
      discount_type: "percentage",
      discount_value: 2000,
      minimum_order_paise: 0,
      max_discount_paise: null,
      starts_at: new Date(Date.now() - 3600_000).toISOString(),
      expires_at: null,
      usage_limit: null,
      usage_count: 0,
      per_customer_limit: 1,
      active: false,
    },
    {
      code: `F3EXHAUSTED_${suffix}`,
      description: "F3 test exhausted coupon",
      discount_type: "percentage",
      discount_value: 2000,
      minimum_order_paise: 0,
      max_discount_paise: null,
      starts_at: new Date(Date.now() - 3600_000).toISOString(),
      expires_at: null,
      usage_limit: 1,
      usage_count: 1,
      per_customer_limit: 1,
      active: true,
    },
  ];
}

function formatInrTest(paise: number) {
  const rupees = paise / 100;
  const hasPaise = paise % 100 !== 0;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  })}`;
}

test.describe("Phase F3 — Pricing, GST & Coupons Live Verification", () => {
  test.skip(!hasLiveDb, "Requires live Supabase env (.env.local) to seed/cleanup temporary test coupons");

  test("consistent pricing, GST-inclusive totals, coupon validation, persistence, and recalculation across cart & checkout", async ({
    page,
  }, testInfo) => {
    const suffix = testInfo.project.name.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const coupons = buildTestCoupons(suffix);
    const admin = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: settingsRow } = await admin
      .from("store_settings")
      .select("flat_shipping_paise")
      .eq("id", true)
      .maybeSingle();
    const flatShip = settingsRow?.flat_shipping_paise ?? 0;
    const { error: seedError } = await admin
      .from("coupons")
      .upsert(coupons, { onConflict: "code" });
    if (seedError) throw new Error(`Failed to upsert test coupons: ${seedError.message}`);

    const screenshotDir =
      "/Users/priyanshusrivastava/.gemini/antigravity/brain/6082c947-f052-4b88-b710-2e1aca3942b7/scratch";

    try {
    // 1. Product detail pricing consistency
    await page.goto("/products/kasturi");
    await expect(page.getByText("₹149", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("MRP ₹199", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("25% off").first()).toBeVisible();

    // Add Kasturi 50g Pack to cart
    await page.getByRole("button", { name: /add to cart/i }).first().click();
    await expect(page.getByRole("heading", { name: /shopping cart/i })).toBeVisible();

    // 2. Cart page: initial subtotal & GST
    await page.goto("/cart");
    await expect(page.getByText("₹149").first()).toBeVisible();
    await expect(page.getByText("₹15.96")).toBeVisible();

    const cartInput = page.locator("#coupon");
    const cartApply = page.getByRole("button", { name: /^apply$/i });

    // Invalid, expired, inactive, exhausted, and minimum-not-met coupons
    for (const [code, expectedMsg] of [
      ["NOPE123", /not valid/i],
      [`F3EXPIRED_${suffix}`, /expired/i],
      [`F3INACTIVE_${suffix}`, /not valid/i],
      [`F3EXHAUSTED_${suffix}`, /usage limit/i],
      [`F3TEST10_${suffix}`, /minimum value/i],
    ] as const) {
      await cartInput.fill(code);
      await cartApply.click();
      await expect(page.getByRole("alert").filter({ hasText: expectedMsg })).toBeVisible();
    }

    // Increase quantity to 2 -> Subtotal ₹298, apply F3TEST10 -> −₹29.80, GST ₹28.74, Total ₹268.20
    await page.getByRole("button", { name: /increase quantity of kasturi/i }).click();
    await expect(page.getByText("₹298").first()).toBeVisible();

    await cartInput.fill(`F3TEST10_${suffix}`);
    await cartApply.click();
    await expect(page.getByText("−₹29.80")).toBeVisible();
    await expect(page.getByText("₹28.74")).toBeVisible();
    await expect(page.getByText(formatInrTest(26820 + flatShip))).toBeVisible();
    await page.screenshot({
      path: `${screenshotDir}/f3-cart-${testInfo.project.name}.png`,
      fullPage: true,
    });

    // Refresh /cart -> coupon persists
    await page.reload();
    await expect(page.getByText("−₹29.80")).toBeVisible();
    await expect(page.getByText(formatInrTest(26820 + flatShip))).toBeVisible();

    // Navigate to /checkout -> coupon & totals persist
    await page.getByRole("link", { name: /proceed to checkout/i }).click();
    await expect(page).toHaveURL(/\/checkout/);
    await expect(page.getByText("−₹29.80")).toBeVisible();
    await expect(page.getByText("₹28.74")).toBeVisible();
    await expect(page.getByText(formatInrTest(26820 + flatShip))).toBeVisible();
    await page.screenshot({
      path: `${screenshotDir}/f3-checkout-${testInfo.project.name}.png`,
      fullPage: true,
    });

    // Refresh /checkout -> coupon persists
    await page.reload();
    await expect(page.getByText("−₹29.80")).toBeVisible();
    await expect(page.getByText(formatInrTest(26820 + flatShip))).toBeVisible();

    // Remove coupon on /checkout -> total returns to ₹298 + shipping
    await page.getByRole("button", { name: new RegExp(`remove coupon F3TEST10_${suffix}`, "i") }).click();
    await expect(page.getByText("−₹29.80")).toHaveCount(0);
    await expect(page.getByText(formatInrTest(29800 + flatShip)).last()).toBeVisible();

    // Apply flat coupon F3FLAT30 on /checkout -> −₹30, total ₹268 + shipping
    await page.locator("#checkout-coupon").fill(`F3FLAT30_${suffix}`);
    await page.getByRole("button", { name: /^apply$/i }).click();
    await expect(page.getByText("−₹30")).toBeVisible();
    await expect(page.getByText(formatInrTest(26800 + flatShip)).last()).toBeVisible();

    // Navigate back to /cart -> F3FLAT30 persists, reduce qty to 1 -> −₹30, total ₹119 + shipping
    await page.getByRole("link", { name: /back to cart/i }).click();
    await expect(page).toHaveURL(/\/cart/);
    await expect(page.getByText("−₹30")).toBeVisible();
    await page.getByRole("button", { name: /decrease quantity of kasturi/i }).click();
    await expect(page.getByText(formatInrTest(11900 + flatShip)).last()).toBeVisible();

    // Remove coupon -> returns to ₹149
    await page.getByRole("button", { name: new RegExp(`remove coupon F3FLAT30_${suffix}`, "i") }).click();
    await expect(page.getByText("−₹30")).toHaveCount(0);
    await expect(page.getByText("₹149").last()).toBeVisible();

    // Mobile horizontal overflow check on /cart
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    } finally {
      await admin.from("coupons").delete().in("code", coupons.map((c) => c.code));
    }
  });
});
