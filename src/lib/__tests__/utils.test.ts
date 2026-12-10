import { describe, expect, it } from "vitest";
import {
  absoluteUrl,
  calculateTaxInclusive,
  formatINR,
  maskEmail,
  safeRedirectPath,
  slugify,
} from "@/lib/utils";

describe("formatINR", () => {
  it("formats paise as Indian rupees", () => {
    expect(formatINR(1234500)).toBe("₹12,345");
  });

  it("supports decimal output", () => {
    expect(formatINR(12345, { showDecimals: true })).toBe("₹123.45");
  });

  it("handles zero", () => {
    expect(formatINR(0)).toBe("₹0");
  });
});

describe("calculateTaxInclusive", () => {
  it("extracts tax from a tax-inclusive amount", () => {
    expect(calculateTaxInclusive(11800, 1800)).toBe(1800);
  });

  it("returns zero when no tax applies", () => {
    expect(calculateTaxInclusive(5000, 0)).toBe(0);
  });

  it("rounds to the nearest paise", () => {
    expect(calculateTaxInclusive(999, 500)).toBe(48);
  });
});

describe("safeRedirectPath", () => {
  it("allows local paths", () => {
    expect(safeRedirectPath("/account/orders")).toBe("/account/orders");
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeRedirectPath("https://evil.example")).toBe("/account");
    expect(safeRedirectPath("//evil.example")).toBe("/account");
  });

  it("uses the supplied fallback", () => {
    expect(safeRedirectPath(null, "/")).toBe("/");
  });
});

describe("slugify", () => {
  it("creates URL-safe slugs", () => {
    expect(slugify("  Sandalwood & Rose  ")).toBe("sandalwood-rose");
  });
});

describe("maskEmail", () => {
  it("masks the local part", () => {
    expect(maskEmail("priyanshu@example.com")).toBe("pr*******@example.com");
  });
});

describe("absoluteUrl", () => {
  it("joins the configured base URL", () => {
    expect(absoluteUrl("/fragrances")).toMatch(/\/fragrances$/);
  });
});
