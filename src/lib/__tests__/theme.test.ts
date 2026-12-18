import { describe, expect, it } from "vitest";
import {
  THEME_STORAGE_KEY,
  getMsUntilNextTransition,
  getScheduledTheme,
  getThemeInitScript,
  isThemePreference,
  resolveTheme,
} from "@/lib/theme";

function localDate(year: number, month: number, day: number, hour: number, min = 0, sec = 0) {
  return new Date(year, month - 1, day, hour, min, sec, 0);
}

describe("time-based theme engine", () => {
  it("validates theme preference values", () => {
    expect(isThemePreference("auto")).toBe(true);
    expect(isThemePreference("light")).toBe(true);
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("system")).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });

  it("activates Light mode from 7 AM (inclusive) to 7 PM (exclusive) in local time", () => {
    expect(getScheduledTheme(localDate(2026, 12, 18, 0, 0))).toBe("dark");
    expect(getScheduledTheme(localDate(2026, 12, 18, 6, 59))).toBe("dark");
    expect(getScheduledTheme(localDate(2026, 12, 18, 7, 0))).toBe("light");
    expect(getScheduledTheme(localDate(2026, 12, 18, 12, 30))).toBe("light");
    expect(getScheduledTheme(localDate(2026, 12, 18, 18, 59))).toBe("light");
    expect(getScheduledTheme(localDate(2026, 12, 18, 19, 0))).toBe("dark");
    expect(getScheduledTheme(localDate(2026, 12, 18, 23, 59))).toBe("dark");
  });

  it("respects manual overrides in resolveTheme", () => {
    const noon = localDate(2026, 12, 18, 12, 0);
    const midnight = localDate(2026, 12, 18, 0, 0);

    expect(resolveTheme("auto", noon)).toBe("light");
    expect(resolveTheme("auto", midnight)).toBe("dark");
    expect(resolveTheme("dark", noon)).toBe("dark");
    expect(resolveTheme("light", midnight)).toBe("light");
  });

  it("computes milliseconds until the next 7 AM or 7 PM transition", () => {
    const before7am = localDate(2026, 12, 18, 6, 59, 30);
    expect(getMsUntilNextTransition(before7am)).toBe(30_050);

    const before7pm = localDate(2026, 12, 18, 18, 59, 0);
    expect(getMsUntilNextTransition(before7pm)).toBe(60_050);

    const lateNight = localDate(2026, 12, 18, 23, 0, 0);
    expect(getMsUntilNextTransition(lateNight)).toBe(8 * 3600 * 1000 + 50);
  });

  it("generates a valid FOUC-prevention init script", () => {
    const script = getThemeInitScript();
    expect(script).toContain(THEME_STORAGE_KEY);
    expect(script).toContain("dataset.theme");
    expect(script).toContain('meta[name="color-scheme"]');
    expect(() => new Function(script)).not.toThrow();
  });
});
