import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  consumeRateLimit: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  env: {
    CRON_SECRET: "cron_secret_1234567890",
  },
  supabaseConfigured: true,
  emailConfigured: false,
  business: { name: "Vasudhaiva" },
}));

vi.mock("@/lib/rate-limit", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

vi.mock("@/lib/supabase/public", () => ({
  createAdminClient: () => ({ rpc: mocks.rpc }),
}));

import { safeRedirectPath } from "@/lib/utils";
import { clientIpFromHeaders } from "@/lib/security";
import { GET as cronReleaseGet } from "@/app/api/cron/release-reservations/route";
import { POST as cartQuotePost } from "@/app/api/cart/quote/route";

describe("Phase 6 — Auth, Redirects, Rate Limiting & Cron Security", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks open redirect vectors in safeRedirectPath", () => {
    expect(safeRedirectPath("/account/orders")).toBe("/account/orders");
    expect(safeRedirectPath("https://evil.com")).toBe("/account");
    expect(safeRedirectPath("//evil.com")).toBe("/account");
    expect(safeRedirectPath("/\\evil.com")).toBe("/account");
    expect(safeRedirectPath("/%2f%2fevil.com")).toBe("/account");
    expect(safeRedirectPath("/account\r\nLocation: https://evil.com")).toBe("/account");
  });

  it("prefers trusted single-value proxy headers over spoofable x-forwarded-for", () => {
    const h1 = new Headers({
      "cf-connecting-ip": "203.0.113.10",
      "x-forwarded-for": "1.2.3.4, 203.0.113.10",
    });
    expect(clientIpFromHeaders(h1)).toBe("203.0.113.10");

    const h2 = new Headers({
      "x-forwarded-for": "1.2.3.4, 198.51.100.22",
    });
    expect(clientIpFromHeaders(h2)).toBe("198.51.100.22");
  });

  it("rejects unauthorized cron requests with 401", async () => {
    const res = await cronReleaseGet(
      new Request("http://localhost:3000/api/cron/release-reservations"),
    );
    expect(res.status).toBe(401);

    const badTokenRes = await cronReleaseGet(
      new Request("http://localhost:3000/api/cron/release-reservations", {
        headers: { authorization: "Bearer wrong_secret_1234567890" },
      }),
    );
    expect(badTokenRes.status).toBe(401);
  });

  it("enforces rate limiting and same-origin checks on /api/cart/quote", async () => {
    const crossOrigin = await cartQuotePost(
      new Request("http://localhost:3000/api/cart/quote", {
        method: "POST",
        headers: { origin: "https://evil.example", host: "localhost:3000" },
        body: JSON.stringify({ items: [] }),
      }),
    );
    expect(crossOrigin.status).toBe(403);

    mocks.consumeRateLimit.mockResolvedValueOnce({ allowed: false, configured: true, retryAfterSeconds: 60 });
    const limited = await cartQuotePost(
      new Request("http://localhost:3000/api/cart/quote", {
        method: "POST",
        headers: { origin: "http://localhost:3000", host: "localhost:3000" },
        body: JSON.stringify({ items: [] }),
      }),
    );
    expect(limited.status).toBe(429);
  });
});
