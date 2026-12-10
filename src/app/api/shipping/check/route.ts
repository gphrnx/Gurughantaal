import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import { evaluatePinServiceability } from "@/lib/commerce/shipping";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

const schema = z.object({
  pinCode: z.string().regex(/^[1-9][0-9]{5}$/),
  variantId: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ ok: false, message: "Invalid request origin." }, { status: 403 });
  }
  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`ship:ip:${ip}`),
    scope: "shipping_check",
    limit: 30,
    windowSeconds: 300,
  });
  if (limit.configured && !limit.allowed) {
    return NextResponse.json(
      { ok: false, message: "Too many PIN code checks. Please wait a moment." },
      { status: 429 },
    );
  }
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, serviceable: false, message: "Enter a valid six-digit Indian PIN code." },
      { status: 422 },
    );
  }

  if (!supabaseConfigured) {
    return NextResponse.json(
      {
        ok: false,
        serviceable: null,
        message:
          "Delivery availability is not configured yet. Please confirm at checkout or contact support.",
      },
      { status: 200 },
    );
  }

  const admin = createAdminClient();
  const { data: settings } = await admin
    .from("store_settings")
    .select("shipping_zones")
    .eq("id", true)
    .maybeSingle();

  const result = evaluatePinServiceability(parsed.data.pinCode, settings?.shipping_zones);

  return NextResponse.json(
    {
      ok: result.serviceable === true,
      serviceable: result.serviceable,
      zoneName: result.zoneName ?? null,
      estimatedDays: result.estimatedDays ?? null,
      message: result.message,
    },
    { status: 200 },
  );
}
