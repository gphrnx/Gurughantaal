import { describe, expect, it } from "vitest";
import { evaluatePinServiceability } from "@/lib/commerce/shipping";

describe("Phase 7 — Shipping Serviceability", () => {
  it("returns serviceable: null when no shipping_zones are configured", () => {
    const res = evaluatePinServiceability("221001", []);
    expect(res.serviceable).toBeNull();
    expect(res.message).toContain("not configured");
  });

  it("rejects invalid PIN codes", () => {
    const res = evaluatePinServiceability("012345", [{ name: "All", mode: "allow", pinPrefixes: ["0"] }]);
    expect(res.serviceable).toBe(false);
  });

  it("respects block rules over allow rules", () => {
    const zones = [
      { name: "UP Metro", mode: "allow", pinPrefixes: ["221"], estimatedDays: "3-4 days" },
      { name: "Remote Block", mode: "block", pinCodes: ["221009"] },
    ];
    expect(evaluatePinServiceability("221001", zones)).toMatchObject({
      serviceable: true,
      zoneName: "UP Metro",
      estimatedDays: "3-4 days",
    });
    expect(evaluatePinServiceability("221009", zones)).toMatchObject({
      serviceable: false,
      zoneName: "Remote Block",
    });
    expect(evaluatePinServiceability("400001", zones)).toMatchObject({
      serviceable: false,
    });
  });
});
