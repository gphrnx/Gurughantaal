import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { quoteCart, CommerceError } from "@/lib/commerce/quote";
import { cartInputSchema } from "@/lib/validation/checkout";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) {
    return jsonError("The store is not configured yet. Cart pricing is unavailable.", 503);
  }

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`quote:ip:${ip}`),
    scope: "cart_quote",
    limit: 60,
    windowSeconds: 60,
  });
  if (!limit.allowed) {
    return jsonError("Too many cart pricing requests. Please wait a moment.", 429);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 32 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  const parsed = cartInputSchema.safeParse(body);
  if (!parsed.success) return jsonError("Please check your cart and try again.", 422);

  try {
    const quote = await quoteCart(parsed.data);
    return jsonOk({ quote });
  } catch (error) {
    if (error instanceof CommerceError) {
      return jsonError(error.message, error.status, { code: error.code });
    }
    console.error("[cart/quote] Unexpected error", error);
    return jsonError("We could not price your cart. Please try again.", 500);
  }
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
