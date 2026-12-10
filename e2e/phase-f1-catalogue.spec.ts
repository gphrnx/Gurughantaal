import { expect, test } from "@playwright/test";

test.describe("Phase F1 — Storefront Listing & Product Detail (Isolated Fixtures)", () => {
  test.skip(
    process.env.VASUDHAIVA_TEST_FIXTURES !== "1",
    "Isolated fixture suite — run with VASUDHAIVA_TEST_FIXTURES=1",
  );
  test("listing page renders purchasable, multi-variant, out-of-stock, and preview cards accurately", async ({
    page,
  }) => {
    await page.goto("/fragrances");

    // Multi-format/multi-variant cards show Select Options
    const selectOptionsLinks = page.getByRole("link", { name: /select options/i });
    await expect(selectOptionsLinks.first()).toBeVisible();

    // Preview card shows Collection preview instead of Format to be announced
    await expect(page.getByText("Collection preview")).toBeVisible();
    await expect(page.getByText(/format to be announced/i)).toHaveCount(0);

    // Broken image card still renders cleanly without broken image crash
    await expect(page.getByText("Kashi Scented").first()).toBeVisible();
  });

  test("product detail supports gallery, variant selection, quantity +/-, Add to Cart, persistence, and Buy Now", async ({
    page,
  }) => {
    await page.goto("/products/rudraksha-scented");

    // Main gallery image visible
    const mainImg = page.locator("main img").first();
    await expect(mainImg).toBeVisible();

    // Defaults to in-stock 50g Pack
    await expect(page.getByText("₹149", { exact: true })).toBeVisible();
    await expect(page.getByText(/in stock · 15 available/i)).toBeVisible();

    // Out-of-stock 250g Temple Pack is disabled
    await expect(page.getByRole("button", { name: /250g temple pack/i })).toBeDisabled();

    // Switch to 120g Jar -> price & MRP & stock update
    await page.getByRole("button", { name: /120g jar/i }).click();
    await expect(page.getByText("₹349", { exact: true })).toBeVisible();
    await expect(page.getByText("MRP ₹399", { exact: true })).toBeVisible();
    await expect(page.getByText(/in stock · 5 available/i)).toBeVisible();

    // Increase quantity to 2 and Add to Cart (on the main PDP purchase panel)
    await page.getByRole("button", { name: /increase quantity/i }).click();
    await page.getByRole("button", { name: /add to cart/i }).first().click();

    // Cart drawer opens and header cart badge updates to 2
    await expect(page.getByRole("heading", { name: /shopping cart/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /shopping cart, 2 items/i })).toBeVisible();

    // Reload page -> cart persists in localStorage
    await page.reload();
    await expect(page.getByRole("button", { name: /shopping cart, 2 items/i })).toBeVisible();

    // Buy Now navigates to /checkout
    await page.getByRole("button", { name: /buy now/i }).click();
    await expect(page).toHaveURL(/\/checkout/, { timeout: 15_000 });
  });

  test("preview product renders image gallery and preserves fragrance context on enquiry", async ({
    page,
  }) => {
    await page.goto("/products/ved-masala");

    // Gallery image is visible (fixes blank image area defect)
    const galleryImg = page.locator("main img").first();
    await expect(galleryImg).toBeVisible();
    await expect(page.getByText("Illustrated concept")).toBeVisible();

    // Enquire link preserves fragrance context
    const enquireLink = page.getByRole("link", { name: /enquire about this fragrance/i });
    await expect(enquireLink).toHaveAttribute(
      "href",
      "/contact?type=product&fragrance=Ved%20Masala",
    );
    await enquireLink.click();
    await expect(page).toHaveURL(/\/contact\?type=product&fragrance=Ved%20Masala/, {
      timeout: 15_000,
    });
    await expect(page.locator("#contact-message")).toHaveValue(/Ved Masala/);
  });

  test("draft product returns 404", async ({ page }) => {
    const response = await page.goto("/products/draft-sandalwood");
    expect(response?.status()).toBe(404);
  });
});
