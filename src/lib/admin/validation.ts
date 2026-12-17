import { INDIAN_STATE_GST_CODES, type IndianState } from "@/lib/indian-states";

/**
 * Pure helpers for admin forms. Kept free of React/Next imports so the parsing
 * rules used by server actions can be unit tested directly.
 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const COUPON_CODE_PATTERN = /^[A-Z0-9_-]{3,32}$/;
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function normaliseSlug(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isValidSlug(value: string) {
  return value.length > 0 && value.length <= 80 && SLUG_PATTERN.test(value);
}

export function normaliseCouponCode(raw: string) {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidCouponCode(value: string) {
  return COUPON_CODE_PATTERN.test(value);
}

/**
 * Parse a rupee string into integer paise. Returns null for negative or
 * unparsable input so callers can reject the form instead of silently writing
 * a price of zero.
 */
export function rupeesToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0;
  const parsed = Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

/**
 * Coupons store percentage discounts as basis points (10% → 1000) and fixed
 * discounts as paise. Returns null when the value is outside the schema's
 * allowed ranges.
 */
export function couponDiscountValue({
  type,
  raw,
}: {
  type: "percentage" | "fixed";
  raw: string;
}): number | null {
  if (type === "percentage") {
    const percent = Number.parseFloat(raw.trim());
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) return null;
    return Math.round(percent * 100);
  }
  const paise = rupeesToPaise(raw);
  if (paise === null || paise <= 0) return null;
  return paise;
}

export function parseTaxConfig({
  existing,
  defaultRatePercent,
  sellerState,
}: {
  existing: unknown;
  defaultRatePercent: string;
  sellerState?: string;
  pricesIncludeTax?: boolean;
}) {
  const current =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  const parsed = Number.parseFloat(defaultRatePercent.trim());
  const bps = Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
  const trimmedState = typeof sellerState === "string" ? sellerState.trim().slice(0, 80) : undefined;
  return {
    ...current,
    default_tax_rate_bps: Math.min(5000, Math.max(0, bps)),
    ...(trimmedState !== undefined ? { seller_state: trimmedState || null } : {}),
    // India MVP only supports GST-inclusive catalogue pricing.
    prices_include_tax: true,
  };
}

export function parseShippingPaise(raw: string, maxPaise = 10_000_000): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > maxPaise) return null;
  return parsed;
}

export function parseUuidArray(values: string[]): string[] {
  const seen = new Set<string>();
  for (const raw of values) {
    const trimmed = raw.trim().toLowerCase();
    if (isUuid(trimmed)) seen.add(trimmed);
  }
  return [...seen];
}

const SOCIAL_KEYS = ["instagram", "facebook", "youtube", "x"] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];

export function parseSocialLinks(
  entries: Partial<Record<SocialKey, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of SOCIAL_KEYS) {
    const value = (entries[key] || "").trim();
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" || url.protocol === "http:") {
        out[key] = url.toString();
      }
    } catch {
      // Ignore malformed URLs rather than storing broken storefront links.
    }
  }
  return out;
}

const LOCAL_ASSET_PATTERN = /^\/assets\/[a-z0-9][a-z0-9/_-]*\.(png|jpe?g|webp|avif|svg)$/i;

/** Only permit known image files inside the bundled /assets tree. */
export function isSafeLocalAssetPath(value: string) {
  return LOCAL_ASSET_PATTERN.test(value) && !value.includes("..") && !value.includes("//");
}

export function parseBannerText(raw: string) {
  const value = raw.trim().replace(/\s+/g, " ");
  return value === "" ? null : value.slice(0, 180);
}

/**
 * `datetime-local` inputs are wall-clock values with no timezone. Admin times
 * are entered in IST, so parse them explicitly as UTC+05:30 (India has no DST)
 * instead of relying on the server's timezone.
 */
export function parseIstDateTime(raw: string): Date | null {
  const value = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)) return null;
  const withSeconds = value.length === 16 ? `${value}:00` : value;
  const date = new Date(`${withSeconds}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseOptionalEmail(raw: string) {
  const value = raw.trim();
  if (value === "") return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? value : undefined;
}

const VALID_GST_STATE_CODES = new Set(Object.values(INDIAN_STATE_GST_CODES));

/**
 * Normalizes and validates an optional 15-character Indian GSTIN.
 * Returns `null` when blank, the uppercase GSTIN when valid, or `undefined` when malformed.
 */
export function parseOptionalGstin(raw: string): string | null | undefined {
  const value = raw.trim().toUpperCase();
  if (value === "") return null;
  if (!GSTIN_PATTERN.test(value)) return undefined;
  return VALID_GST_STATE_CODES.has(value.slice(0, 2)) ? value : undefined;
}

/**
 * Checks that a configured GSTIN's 2-digit state prefix matches the selected
 * seller state. Returns `true` when either value is unset.
 */
export function gstinMatchesSellerState(
  gstin: string | null | undefined,
  sellerState: string | null | undefined,
): boolean {
  if (!gstin || !sellerState) return true;
  const expectedCode = INDIAN_STATE_GST_CODES[sellerState as IndianState];
  if (!expectedCode) return false;
  return gstin.slice(0, 2) === expectedCode;
}

export function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.slice(start, end));

/**
 * Verify the actual file signature rather than trusting the browser-supplied
 * MIME type. Returns the canonical extension or null for unsupported content.
 */
export function sniffImageType(bytes: Uint8Array): "jpg" | "png" | "webp" | "avif" | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (
    bytes.length >= 12 &&
    ascii(bytes, 0, 4) === "RIFF" &&
    ascii(bytes, 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 8) === "ftyp") {
    const brand = ascii(bytes, 8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
  }
  return null;
}

export function parsePinCodes(raw: string): { valid: string[]; invalid: string[] } {
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    if (/^[1-9][0-9]{5}$/.test(trimmed)) {
      valid.add(trimmed);
    } else {
      invalid.push(trimmed);
    }
  }
  return { valid: [...valid], invalid };
}

export function parsePinPrefixes(raw: string): { valid: string[]; invalid: string[] } {
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const token of raw.split(/[\s,;]+/)) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    if (/^[1-9][0-9]{0,4}$/.test(trimmed)) {
      valid.add(trimmed);
    } else {
      invalid.push(trimmed);
    }
  }
  return { valid: [...valid], invalid };
}

export function parsePositiveGrams(raw: string, fallback = 500): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return fallback;
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 100_000) return null;
  return parsed;
}
