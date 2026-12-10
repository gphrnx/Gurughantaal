import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";

const schema = z.object({
  pinCode: z.string().trim().regex(/^[1-9][0-9]{5}$/),
  state: z.string().trim().max(80).optional(),
  variantId: z.string().uuid().optional(),
});

type RpcShippingCheck = {
  serviceable: boolean | null;
  reason?: string;
  message: string;
  zone_name: string | null;
  estimated_days: string | null;
  charge_type: "flat" | "weight_based";
  flat_charge_paise: number;
  base_charge_paise: number;
  base_weight_grams: number;
  additional_weight_grams: number;
  additional_charge_paise: number;
  free_shipping_threshold_paise: number;
  min_order_paise: number;
};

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
  const { data, error } = await admin.rpc("check_shipping_serviceability", {
    p_postal_code: parsed.data.pinCode,
    p_state: parsed.data.state ?? null,
  });

  if (error || !data) {
    return NextResponse.json(
      {
        ok: false,
        serviceable: null,
        message: "We could not verify delivery availability right now. Please try again.",
      },
      { status: 500 },
    );
  }

  const result = data as unknown as RpcShippingCheck;

  return NextResponse.json(
    {
      ok: result.serviceable === true,
      serviceable: result.serviceable,
      zoneName: result.zone_name ?? null,
      estimatedDays: result.estimated_days ?? null,
      chargeType: result.charge_type ?? "flat",
      flatChargePaise: result.flat_charge_paise ?? 0,
      baseChargePaise: result.base_charge_paise ?? 0,
      baseWeightGrams: result.base_weight_grams ?? 500,
      additionalWeightGrams: result.additional_weight_grams ?? 500,
      additionalChargePaise: result.additional_charge_paise ?? 0,
      freeShippingThresholdPaise: result.free_shipping_threshold_paise ?? 0,
      minOrderPaise: result.min_order_paise ?? 0,
      message: result.message,
    },
    { status: 200 },
  );
}
