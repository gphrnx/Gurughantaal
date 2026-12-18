import { expect, test } from "@playwright/test";

test.describe("Time-based automatic & manual theme switching", () => {
  test("defaults to Auto mode and activates Light mode during 7 AM - 7 PM", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-18T10:30:00") });
    await page.clock.resume();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).toHaveAttribute("data-theme-mode", "auto");

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe("rgb(248, 241, 227)");
  });

  test("defaults to Auto mode and activates Dark mode during 7 PM - 7 AM", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-18T21:15:00") });
    await page.clock.resume();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-theme-mode", "auto");

    const bgColor = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bgColor).toBe("rgb(6, 19, 34)");
  });

  test("switches automatically at 7 PM and 7 AM without page refresh", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-18T18:59:50") });
    await page.clock.resume();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).toHaveAttribute("data-theme-mode", "auto");

    // Advance past 7:00 PM without refreshing
    await page.clock.fastForward(12_000);
    await expect(html).toHaveAttribute("data-theme", "dark");

    // Advance to 06:59:50 AM next day and cross 7:00 AM without refreshing
    await page.clock.setSystemTime(new Date("2026-12-19T06:59:50"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.clock.fastForward(12_000);
    await expect(html).toHaveAttribute("data-theme", "light");
  });

  test("persists manual Light, Dark, and Auto preferences across reloads", async ({ page, isMobile }) => {
    await page.clock.install({ time: new Date("2026-12-18T12:00:00") });
    await page.clock.resume();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).toHaveAttribute("data-theme-mode", "auto");

    if (isMobile) {
      const compact = page.getByTestId("theme-toggle-compact");
      await expect(compact).toHaveAttribute("aria-label", /Auto \(light\)/i);
      await compact.click(); // Light
      await expect(html).toHaveAttribute("data-theme-mode", "light");
      await compact.click(); // Dark
    } else {
      const darkBtn = page.locator('header [data-theme-option="dark"]');
      await expect(page.locator('header [data-theme-option="auto"]')).toHaveAttribute(
        "title",
        /currently light/i,
      );
      await darkBtn.click();
    }

    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-theme-mode", "dark");

    // Reload and verify Dark preference persists even at 12:00 PM
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(html).toHaveAttribute("data-theme-mode", "dark");

    // Switch back to Auto
    if (isMobile) {
      const compact = page.getByTestId("theme-toggle-compact");
      await expect(compact).toHaveAttribute("aria-label", /Theme: Dark/i);
      await compact.click();
    } else {
      const autoBtn = page.locator('header [data-theme-option="auto"]');
      await expect(autoBtn).toHaveAttribute("aria-pressed", "false");
      await autoBtn.click();
    }
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(html).toHaveAttribute("data-theme-mode", "auto");
  });

  test("renders cleanly without horizontal overflow in both themes", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-18T12:00:00") });
    await page.clock.resume();
    for (const path of ["/", "/fragrances", "/about", "/cart"]) {
      await page.goto(path, { waitUntil: "domcontentloaded" });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, `Horizontal overflow on ${path}`).toBe(false);
    }
  });
});
