export type ThemePreference = "auto" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "vasudhaiva-theme-preference";
export const LIGHT_START_HOUR = 7;
export const DARK_START_HOUR = 19;

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "auto" || value === "light" || value === "dark";
}

/**
 * Returns "light" between 07:00 (inclusive) and 19:00 (exclusive) in local time,
 * and "dark" otherwise.
 */
export function getScheduledTheme(date: Date = new Date()): ResolvedTheme {
  const hour = date.getHours();
  return hour >= LIGHT_START_HOUR && hour < DARK_START_HOUR ? "light" : "dark";
}

export function resolveTheme(
  preference: ThemePreference,
  date: Date = new Date(),
): ResolvedTheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return getScheduledTheme(date);
}

/**
 * Computes milliseconds from `date` until the next 07:00 or 19:00 local boundary,
 * with a small +50ms buffer so `new Date().getHours()` has crossed the boundary.
 */
export function getMsUntilNextTransition(date: Date = new Date()): number {
  const next = new Date(date.getTime());
  const hour = date.getHours();

  if (hour < LIGHT_START_HOUR) {
    next.setHours(LIGHT_START_HOUR, 0, 0, 0);
  } else if (hour < DARK_START_HOUR) {
    next.setHours(DARK_START_HOUR, 0, 0, 0);
  } else {
    next.setDate(next.getDate() + 1);
    next.setHours(LIGHT_START_HOUR, 0, 0, 0);
  }

  return Math.max(50, next.getTime() - date.getTime() + 50);
}

export function readStoredThemePreference(): ThemePreference {
  if (typeof window === "undefined") return "auto";
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : "auto";
  } catch {
    return "auto";
  }
}

export function writeStoredThemePreference(preference: ThemePreference): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage errors (e.g. private browsing / blocked site data).
  }
}

/**
 * Synchronous inline script executed in <head> before first paint to prevent FOUC.
 */
export function getThemeInitScript(): string {
  return `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var p="auto";try{var s=window.localStorage.getItem(k);if(s==="auto"||s==="light"||s==="dark")p=s;}catch(e){}var h=new Date().getHours();var r=p==="auto"?(h>=${LIGHT_START_HOUR}&&h<${DARK_START_HOUR}?"light":"dark"):p;var root=document.documentElement;root.dataset.theme=r;root.dataset.themeMode=p;root.style.colorScheme=r;var m=document.querySelector('meta[name="color-scheme"]');if(m)m.setAttribute("content",r);}catch(e){}})();`;
}
