import { NextResponse } from "next/server";
import { z } from "zod";
import { supabaseConfigured } from "@/lib/env";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIpFromHeaders, hashRateLimitKey, isSameOrigin } from "@/lib/security";
import { createPublicClient } from "@/lib/supabase/public";

export const runtime = "nodejs";

const syncInputSchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.number().int().min(1).max(99),
        unitPricePaise: z.number().int().min(0).optional(),
      }),
    )
    .max(20),
});

export type CartSyncEntry = {
  variantId: string;
  available: boolean;
  issue: "unavailable" | "out_of_stock" | "insufficient_stock" | null;
  unitPricePaise: number;
  mrpPaise: number;
  availableStock: number;
  priceChanged: boolean;
};

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("Invalid request origin.", 403);
  if (!supabaseConfigured) {
    return jsonOk({ entries: [] as CartSyncEntry[] });
  }

  const ip = clientIpFromHeaders(request.headers);
  const limit = await consumeRateLimit({
    key: hashRateLimitKey(`cart_sync:ip:${ip}`),
    scope: "cart_quote",
    limit: 60,
    windowSeconds: 60,
  });
  if (!limit.allowed) {
    return jsonError("Too many cart refresh requests. Please wait a moment.", 429);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 32 * 1024);
  } catch {
    return jsonError("Invalid request format.", 415);
  }

  const parsed = syncInputSchema.safeParse(body);
  if (!parsed.success) return jsonError("Invalid cart payload.", 422);

  if (parsed.data.items.length === 0) {
    return jsonOk({ entries: [] as CartSyncEntry[] });
  }

  const supabase = createPublicClient();
  if (!supabase) return jsonOk({ entries: [] as CartSyncEntry[] });

  const variantIds = [...new Set(parsed.data.items.map((item) => item.variantId))];
  const { data, error } = await supabase
    .from("product_variants")
    .select("id, price_paise, mrp_paise, stock_available, stock_reserved, active, products!inner(status)")
    .in("id", variantIds);

  if (error) {
    console.error("[cart/sync] Query failed", { code: error.code });
    return jsonError("Could not verify cart availability.", 500);
  }

  const byId = new Map<
    string,
    {
      price_paise: number;
      mrp_paise: number;
      stock_available: number;
      stock_reserved: number;
      active: boolean;
      products: { status: string } | Array<{ status: string }>;
    }
  >();
  for (const row of data ?? []) {
    byId.set(row.id, row);
  }

  const entries: CartSyncEntry[] = parsed.data.items.map((item) => {
    const row = byId.get(item.variantId);
    const productStatus = row
      ? Array.isArray(row.products)
        ? row.products[0]?.status
        : row.products?.status
      : null;

    if (!row || !row.active || productStatus !== "published" || row.price_paise <= 0) {
      return {
        variantId: item.variantId,
        available: false,
        issue: "unavailable",
        unitPricePaise: item.unitPricePaise ?? 0,
        mrpPaise: 0,
        availableStock: 0,
        priceChanged: false,
      };
    }

    const availableStock = Math.max(0, Number(row.stock_available) - Number(row.stock_reserved));
    const priceChanged =
      typeof item.unitPricePaise === "number" && item.unitPricePaise !== Number(row.price_paise);

    if (availableStock <= 0) {
      return {
        variantId: item.variantId,
        available: false,
        issue: "out_of_stock",
        unitPricePaise: Number(row.price_paise),
        mrpPaise: Number(row.mrp_paise),
        availableStock: 0,
        priceChanged,
      };
    }

    if (item.quantity > availableStock) {
      return {
        variantId: item.variantId,
        available: true,
        issue: "insufficient_stock",
        unitPricePaise: Number(row.price_paise),
        mrpPaise: Number(row.mrp_paise),
        availableStock,
        priceChanged,
      };
    }

    return {
      variantId: item.variantId,
      available: true,
      issue: null,
      unitPricePaise: Number(row.price_paise),
      mrpPaise: Number(row.mrp_paise),
      availableStock,
      priceChanged,
    };
  });

  return jsonOk({ entries });
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
