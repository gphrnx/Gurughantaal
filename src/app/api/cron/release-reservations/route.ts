import { NextResponse } from "next/server";
import { env, supabaseConfigured } from "@/lib/env";
import { processPendingLowStockAlerts } from "@/lib/notifications/inventory-alerts";
import { safeEqualStrings } from "@/lib/security";
import { createAdminClient } from "@/lib/supabase/public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorised(request: Request) {
  const secret = env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") || "";
  return safeEqualStrings(header, `Bearer ${secret}`);
}

async function release() {
  if (!supabaseConfigured) {
    return NextResponse.json({ ok: false, message: "Not configured." }, { status: 503 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("release_expired_reservations");
  if (error) {
    console.error("[cron] Reservation release failed", { code: error.code });
    return NextResponse.json({ ok: false, message: "Release failed." }, { status: 500 });
  }
  await processPendingLowStockAlerts().catch((err) => {
    console.error("[cron] Low-stock alert dispatch failed", {
      message: err instanceof Error ? err.message : "unknown",
    });
  });
  return NextResponse.json({ ok: true, released: Number(data ?? 0) });
}

export async function GET(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized." }, { status: 401 });
  }
  return release();
}

export async function POST(request: Request) {
  if (!authorised(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized." }, { status: 401 });
  }
  return release();
}
