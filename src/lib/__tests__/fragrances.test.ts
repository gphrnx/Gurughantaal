import { describe, expect, it } from "vitest";
import { fragranceCategories, fragranceSeed, getFragranceSeed } from "@/lib/fragrances";

describe("fragrance catalogue seed", () => {
  it("contains exactly the thirteen supplied fragrances", () => {
    expect(fragranceSeed).toHaveLength(13);
  });

  it("uses unique slugs and names", () => {
    expect(new Set(fragranceSeed.map((fragrance) => fragrance.slug)).size).toBe(13);
    expect(new Set(fragranceSeed.map((fragrance) => fragrance.englishName)).size).toBe(13);
  });

  it("assigns every fragrance to a known category", () => {
    const categories = new Set(fragranceCategories.map((category) => category.value));
    for (const fragrance of fragranceSeed) {
      expect(categories.has(fragrance.category)).toBe(true);
    }
  });

  it("ships a product illustration and Hindi name", () => {
    for (const fragrance of fragranceSeed) {
      expect(fragrance.image).toMatch(/^\/assets\/products\/.+\.webp$/);
      expect(fragrance.hindiName.length).toBeGreaterThan(0);
    }
  });

  it("looks up a fragrance by slug", () => {
    expect(getFragranceSeed("kasturi")?.englishName).toBe("Kasturi");
    expect(getFragranceSeed("not-a-fragrance")).toBeUndefined();
  });
});
