import { describe, expect, it } from "vitest";
import {
  couponDiscountValue,
  gstinMatchesSellerState,
  isSafeLocalAssetPath,
  isUuid,
  isValidCouponCode,
  isValidSlug,
  normaliseCouponCode,
  normaliseSlug,
  parseBannerText,
  parseIstDateTime,
  parseOptionalEmail,
  parseOptionalGstin,
  parseShippingPaise,
  parseSocialLinks,
  parseTaxConfig,
  parseUuidArray,
  rupeesToPaise,
  sniffImageType,
} from "@/lib/admin/validation";

describe("admin form helpers", () => {
  it("normalises and validates slugs", () => {
    expect(normaliseSlug("  Kasturi Special  ")).toBe("kasturi-special");
    expect(normaliseSlug("Oud & Amber!")).toBe("oud-amber");
    expect(isValidSlug("oud-amber")).toBe(true);
    expect(isValidSlug("Oud Amber")).toBe(false);
    expect(isValidSlug("-bad")).toBe(false);
  });

  it("normalises coupon codes", () => {
    expect(normaliseCouponCode(" welcome 10 ")).toBe("WELCOME10");
    expect(isValidCouponCode("WELCOME10")).toBe(true);
    expect(isValidCouponCode("no")).toBe(false);
    expect(isValidCouponCode("bad code")).toBe(false);
  });

  it("converts rupees to paise without accepting negatives", () => {
    expect(rupeesToPaise("249.50")).toBe(24950);
    expect(rupeesToPaise("")).toBe(0);
    expect(rupeesToPaise("-1")).toBeNull();
    expect(rupeesToPaise("abc")).toBeNull();
  });

  it("converts coupon values to the database representation", () => {
    expect(couponDiscountValue({ type: "percentage", raw: "10" })).toBe(1000);
    expect(couponDiscountValue({ type: "percentage", raw: "0" })).toBeNull();
    expect(couponDiscountValue({ type: "percentage", raw: "101" })).toBeNull();
    expect(couponDiscountValue({ type: "fixed", raw: "150" })).toBe(15000);
    expect(couponDiscountValue({ type: "fixed", raw: "0" })).toBeNull();
  });

  it("keeps tax configuration within the schema bounds", () => {
    expect(
      parseTaxConfig({
        existing: { prices_include_tax: true },
        defaultRatePercent: "12",
        pricesIncludeTax: true,
      }),
    ).toEqual({ prices_include_tax: true, default_tax_rate_bps: 1200 });

    expect(
      parseTaxConfig({
        existing: null,
        defaultRatePercent: "90",
        pricesIncludeTax: false,
      }),
    ).toEqual({ prices_include_tax: true, default_tax_rate_bps: 5000 });

    expect(
      parseTaxConfig({
        existing: { custom: "kept" },
        defaultRatePercent: "not-a-number",
        pricesIncludeTax: true,
      }),
    ).toMatchObject({ custom: "kept", default_tax_rate_bps: 0 });
  });

  it("drops malformed social links and accepts https URLs", () => {
    expect(
      parseSocialLinks({
        instagram: "https://instagram.com/vasudhaiva",
        facebook: "not a url",
        youtube: "",
        x: "https://x.com/vasudhaiva",
      }),
    ).toEqual({
      instagram: "https://instagram.com/vasudhaiva",
      x: "https://x.com/vasudhaiva",
    });
  });

  it("trims the announcement banner and validates emails", () => {
    expect(parseBannerText("  Free   shipping over ₹999  ")).toBe("Free shipping over ₹999");
    expect(parseBannerText("   ")).toBeNull();
    expect(parseOptionalEmail("")).toBeNull();
    expect(parseOptionalEmail("hello@example.com")).toBe("hello@example.com");
    expect(parseOptionalEmail("broken")).toBeUndefined();
  });

  it("validates Indian GSTIN format and seller state code alignment", () => {
    expect(parseOptionalGstin("")).toBeNull();
    expect(parseOptionalGstin(" 07abcde1234f1z5 ")).toBe("07ABCDE1234F1Z5");
    expect(parseOptionalGstin("99ABCDE1234F1Z5")).toBeUndefined();
    expect(parseOptionalGstin("INVALID")).toBeUndefined();

    expect(gstinMatchesSellerState("07ABCDE1234F1Z5", "Delhi")).toBe(true);
    expect(gstinMatchesSellerState("27ABCDE1234F1Z5", "Maharashtra")).toBe(true);
    expect(gstinMatchesSellerState("07ABCDE1234F1Z5", "Maharashtra")).toBe(false);
    expect(gstinMatchesSellerState(null, "Delhi")).toBe(true);
    expect(gstinMatchesSellerState("07ABCDE1234F1Z5", null)).toBe(true);
  });

  it("accepts only well-formed UUIDs for storage paths", () => {
    expect(isUuid("55555555-5555-4555-8555-555555555555")).toBe(true);
    expect(isUuid("../../etc/passwd")).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
  });

  it("validates shipping paise bounds and deduplicates UUID scope arrays", () => {
    expect(parseShippingPaise("")).toBe(0);
    expect(parseShippingPaise("7500")).toBe(7500);
    expect(parseShippingPaise("-100")).toBeNull();
    expect(parseShippingPaise("12.5")).toBeNull();
    expect(parseShippingPaise("99999999")).toBeNull();
    expect(
      parseUuidArray([
        "55555555-5555-4555-8555-555555555555",
        "55555555-5555-4555-8555-555555555555",
        "not-a-uuid",
      ]),
    ).toEqual(["55555555-5555-4555-8555-555555555555"]);
  });

  it("permits only bundled image paths for the logo override", () => {
    expect(isSafeLocalAssetPath("/assets/brand/vasudhaiva-logo.png")).toBe(true);
    expect(isSafeLocalAssetPath("/assets/brand/logo.webp")).toBe(true);
    expect(isSafeLocalAssetPath("/assets/../../etc/passwd")).toBe(false);
    expect(isSafeLocalAssetPath("/assets//brand/logo.png")).toBe(false);
    expect(isSafeLocalAssetPath("/assets/brand/logo.svg")).toBe(true);
    expect(isSafeLocalAssetPath("/assets/brand/logo.exe")).toBe(false);
    expect(isSafeLocalAssetPath("https://example.com/logo.png")).toBe(false);
  });

  it("parses admin date-times as IST regardless of server timezone", () => {
    expect(parseIstDateTime("2026-12-05T10:30")?.toISOString()).toBe(
      "2026-12-05T05:00:00.000Z",
    );
    expect(parseIstDateTime("2026-12-05T10:30:45")?.toISOString()).toBe(
      "2026-12-05T05:00:45.000Z",
    );
    expect(parseIstDateTime("not-a-date")).toBeNull();
  });

  it("detects real image signatures instead of trusting the MIME type", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("jpg");
    expect(
      sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe("png");
    expect(
      sniffImageType(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
        ]),
      ),
    ).toBe("webp");
    expect(
      sniffImageType(
        new Uint8Array([
          0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66,
        ]),
      ),
    ).toBe("avif");
    expect(sniffImageType(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
  });
});
