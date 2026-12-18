import { expect, test } from "@playwright/test";

const publicPages = [
  ["/", "GURU GHANTAAL"],
  ["/fragrances", "Fragrances"],
  ["/about", "Essence"],
  ["/why-vasudhaiva", "Vasudhaiva"],
  ["/contact", "Contact"],
  ["/bulk-orders", "Bulk"],
  ["/track-order", "Track"],
  ["/cart", "Your cart is waiting"],
  ["/policies/shipping", "Shipping Policy"],
] as const;

for (const [path, heading] of publicPages) {
  test(`${path} renders without a server error`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBeLessThan(400);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading, { timeout: 20_000 });
    await expect(page.locator("main")).toBeVisible();
  });
}

test("unknown routes render the branded 404 page", async ({ page }) => {
  const response = await page.goto("/this-page-does-not-exist");
  expect(response?.status()).toBe(404);
  await expect(page.locator("body")).toContainText("404");
});

test("checkout is honest when payments are not configured", async ({ page }) => {
  await page.goto("/checkout");
  await expect(
    page.getByRole("heading", { level: 1 }),
  ).toContainText(/Your cart is empty|cart is waiting|not configured/i, { timeout: 20_000 });
});

test("admin requires authentication", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.locator("body")).toContainText(/Admin access|Sign in/i);
});

for (const path of [
  "/admin/products/new",
  "/admin/categories",
  "/admin/coupons",
  "/admin/customers",
  "/admin/orders",
]) {
  test(`${path} stays behind the admin gate`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBeLessThan(400);
    await expect(page.locator("body")).toContainText(/Admin access|Sign in/i);
  });
}
