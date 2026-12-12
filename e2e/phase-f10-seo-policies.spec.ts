import { expect, test } from "@playwright/test";

const POLICY_SLUGS = ["shipping", "returns", "cancellation", "privacy", "terms"] as const;

test.describe("Phase F10 — Storefront Content, SEO & Policies", () => {
  test("all five policy pages render with canonical, headings, and zero horizontal overflow", async ({
    page,
  }, testInfo) => {
    for (const slug of POLICY_SLUGS) {
      await page.goto(`/policies/${slug}`);
      await expect(page.locator("h1").first()).toBeVisible();

      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical).toContain(`/policies/${slug}`);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Horizontal overflow on /policies/${slug} (${testInfo.project.name})`).toBe(
        false,
      );
    }
  });

  test("footer links include all five policies", async ({ page }) => {
    await page.goto("/");
    const footer = page.locator("footer");
    for (const slug of POLICY_SLUGS) {
      await expect(footer.locator(`a[href="/policies/${slug}"]`).first()).toBeVisible();
    }
  });

  test("home, fragrances, product, about, and contact have valid metadata and JSON-LD", async ({
    page,
  }) => {
    await page.goto("/");
    const homeTitle = await page.title();
    expect(homeTitle).toContain("Vasudhaiva");
    const homeDesc = await page.locator('meta[name="description"]').getAttribute("content");
    expect(homeDesc && homeDesc.length).toBeGreaterThan(20);
    const homeJsonLd = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(homeJsonLd).toBeTruthy();
    const org = JSON.parse(homeJsonLd!);
    expect(org["@type"]).toBe("Organization");
    expect(org.name).toBe("Vasudhaiva");

    await page.goto("/products/kasturi");
    const prodJsonLdScripts = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    const parsedScripts = prodJsonLdScripts.map((raw) => JSON.parse(raw));
    expect(parsedScripts.some((doc) => doc["@type"] === "Product")).toBe(true);
    expect(parsedScripts.some((doc) => doc["@type"] === "BreadcrumbList")).toBe(true);

    for (const route of ["/fragrances", "/about", "/contact"]) {
      await page.goto(route);
      await expect(page.locator("h1").first()).toBeVisible();
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical).toContain(route);
    }
  });

  test("robots.txt and sitemap.xml enforce private route exclusions and list policies", async ({
    request,
  }) => {
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    for (const disallowed of ["/admin", "/account", "/cart", "/checkout", "/wishlist"]) {
      expect(robotsText).toContain(`Disallow: ${disallowed}`);
    }

    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    const sitemapText = await sitemapRes.text();
    for (const slug of POLICY_SLUGS) {
      expect(sitemapText).toContain(`/policies/${slug}`);
    }
    expect(sitemapText).toContain("/fragrances");
    expect(sitemapText).toContain("/about");
    expect(sitemapText).toContain("/contact");
    expect(sitemapText).not.toContain("/admin");
    expect(sitemapText).not.toContain("/checkout");
  });
});
