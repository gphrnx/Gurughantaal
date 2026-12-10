import { describe, expect, it } from "vitest";
import {
  calculateWeightBasedShippingPaise,
  evaluatePinServiceability,
  inferIndianStateFromPin,
  isValidIndianPin,
} from "@/lib/commerce/shipping";
import { parsePinCodes, parsePinPrefixes, parsePositiveGrams } from "@/lib/admin/validation";

describe("Phase F4 — Shipping helpers & validation", () => {
  it("validates 6-digit Indian PIN codes", () => {
    expect(isValidIndianPin("110001")).toBe(true);
    expect(isValidIndianPin("400001")).toBe(true);
    expect(isValidIndianPin("012345")).toBe(false);
    expect(isValidIndianPin("12345")).toBe(false);
    expect(isValidIndianPin("11000A")).toBe(false);
  });

  it("infers Indian states from PIN prefixes", () => {
    expect(inferIndianStateFromPin("110001")).toBe("Delhi");
    expect(inferIndianStateFromPin("400001")).toBe("Maharashtra");
    expect(inferIndianStateFromPin("560001")).toBe("Karnataka");
    expect(inferIndianStateFromPin("737101")).toBe("Sikkim");
    expect(inferIndianStateFromPin("744101")).toBe("Andaman and Nicobar Islands");
    expect(inferIndianStateFromPin("012345")).toBeNull();
  });

  it("calculates weight-based shipping in integer paise using ceil slabs", () => {
    const params = {
      baseChargePaise: 5900,
      baseWeightGrams: 100,
      additionalWeightGrams: 100,
      additionalChargePaise: 2500,
    };
    expect(calculateWeightBasedShippingPaise({ ...params, totalWeightGrams: 50 })).toBe(5900);
    expect(calculateWeightBasedShippingPaise({ ...params, totalWeightGrams: 100 })).toBe(5900);
    expect(calculateWeightBasedShippingPaise({ ...params, totalWeightGrams: 150 })).toBe(8400);
    expect(calculateWeightBasedShippingPaise({ ...params, totalWeightGrams: 200 })).toBe(8400);
    expect(calculateWeightBasedShippingPaise({ ...params, totalWeightGrams: 250 })).toBe(10900);
  });

  it("parses and validates admin PIN codes, prefixes, and weights", () => {
    expect(parsePinCodes("110001, 400001, 012345, abc")).toEqual({
      valid: ["110001", "400001"],
      invalid: ["012345", "abc"],
    });
    expect(parsePinPrefixes("110, 201, 01, 123456")).toEqual({
      valid: ["110", "201"],
      invalid: ["01", "123456"],
    });
    expect(parsePositiveGrams("", 500)).toBe(500);
    expect(parsePositiveGrams("250", 500)).toBe(250);
    expect(parsePositiveGrams("0", 500)).toBeNull();
    expect(parsePositiveGrams("-50", 500)).toBeNull();
  });

  it("evaluates legacy shipping_zones JSONB safely", () => {
    const zones = [
      { name: "Blocked", mode: "block", pinCodes: ["744101"] },
      { name: "Delhi", mode: "allow", pinPrefixes: ["110"], estimatedDays: "2-3 days" },
    ];
    expect(evaluatePinServiceability("744101", zones).serviceable).toBe(false);
    expect(evaluatePinServiceability("110001", zones)).toMatchObject({
      serviceable: true,
      zoneName: "Delhi",
      estimatedDays: "2-3 days",
    });
    expect(evaluatePinServiceability("560001", zones).serviceable).toBe(false);
  });
});
