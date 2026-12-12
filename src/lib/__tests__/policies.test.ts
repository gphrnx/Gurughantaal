import { describe, expect, it } from "vitest";
import { getPolicy, policies } from "@/lib/policies";

describe("store policies", () => {
  it("publishes the five required policy pages", () => {
    expect(policies.map((policy) => policy.slug).sort()).toEqual([
      "cancellation",
      "privacy",
      "returns",
      "shipping",
      "terms",
    ]);
  });

  it("gives every policy a title, description and sections", () => {
    for (const policy of policies) {
      expect(policy.title.length).toBeGreaterThan(0);
      expect(policy.description.length).toBeGreaterThan(0);
      expect(policy.sections.length).toBeGreaterThan(0);
      expect(policy.updated.length).toBeGreaterThan(0);
    }
  });

  it("does not claim unsupported certifications or guarantees", () => {
    const text = JSON.stringify(policies).toLowerCase();
    for (const phrase of [
      "100% natural",
      "gmp certified",
      "iso certified",
      "fda approved",
      "clinically proven",
    ]) {
      expect(text).not.toContain(phrase);
    }
  });

  it("resolves policies by slug", () => {
    expect(getPolicy("shipping")?.title).toBe("Shipping Policy");
    expect(getPolicy("unknown")).toBeNull();
  });
});
