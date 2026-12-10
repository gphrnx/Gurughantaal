import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function hashRateLimitKey(value: string) {
  const secret =
    process.env.CONTACT_RATE_LIMIT_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "local-development-only";
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function clientIpFromHeaders(headers: Headers) {
  // Prefer single-value edge/proxy headers over multi-value x-forwarded-for
  const cfIp = headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 64);

  const vercelIp = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 64);

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    // Rightmost untrusted hop is harder to spoof than leftmost client-supplied header
    if (parts.length > 0) return parts[parts.length - 1].slice(0, 64);
  }
  return "unknown";
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
    return originUrl.host === host;
  } catch {
    return false;
  }
}

export function generateEnquiryReference() {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, "");
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `VQ-${date}-${suffix}`;
}

export function safeEqualStrings(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

const buckets = new Map<string, { count: number; resetAt: number }>();

/** Development-only fallback; production rate limiting lives in PostgreSQL. */
export function inMemoryRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: Math.ceil(windowMs / 1000) };
  }
  if (bucket.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
    };
  }
  bucket.count += 1;
  return { allowed: true, retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000) };
}
