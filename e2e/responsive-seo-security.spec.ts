import { expect, test } from "@playwright/test";

const VIEWPORTS = [360, 390, 768, 1024, 1440] as const;
const KEY_ROUTES = ["/", "/fragrances", "/cart", "/track-order", "/contact", "/login"] as const;

test.describe("Phase 9 & 10 — Responsive, SEO, Accessibility & Security", () => {
  for (const width of VIEWPORTS) {
    test(`no horizontal overflow at ${width}px on key storefront routes`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const route of KEY_ROUTES) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        const overflow = await page.evaluate(() => {
          return document.documentElement.scrollWidth > window.innerWidth;
        });
        expect(overflow, `Horizontal overflow detected on ${route} at ${width}px`).toBe(false);
      }
    });
  }

  test("SEO metadata, robots.txt, and sitemap.xml are valid", async ({ page, request }) => {
    await page.goto("/");
    const title = await page.title();
    expect(title.length).toBeGreaterThan(5);

    const description = await page.locator('meta[name="description"]').getAttribute("content");
    expect(description && description.length).toBeGreaterThan(20);

    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain("Disallow: /admin");
    expect(robotsTxt).toContain("Disallow: /account");
    expect(robotsTxt).toContain("Disallow: /checkout");

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain("<urlset");
    expect(sitemapXml).toContain("/fragrances");
  });

  test("core landmarks and image alt attributes are present", async ({ page }) => {
    for (const route of ["/", "/fragrances", "/contact"]) {
      await page.goto(route);
      await expect(page.locator("main")).toBeVisible();
      await expect(page.locator("h1")).toHaveCount(1);
      const missingAlt = await page.evaluate(() => {
        return Array.from(document.querySelectorAll("img")).filter(
          (img) => !img.hasAttribute("alt"),
        ).length;
      });
      expect(missingAlt, `Images missing alt on ${route}`).toBe(0);
    }
  });

  test("protected internal and invoice endpoints reject unauthenticated callers", async ({ request }) => {
    const cronRes = await request.get("/api/cron/release-reservations");
    expect(cronRes.status()).toBe(401);

    const reconcileRes = await request.post("/api/internal/reconcile-payments");
    expect([401, 503]).toContain(reconcileRes.status());

    const invoiceRes = await request.get("/api/orders/VSD-000001/invoice");
    expect([404, 503]).toContain(invoiceRes.status());
  });
});
