import { NextResponse } from "next/server";
import {
  emailConfigured,
  razorpayConfigured,
  supabaseConfigured,
  supabasePublicConfigured,
} from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";

export const dynamic = "force-dynamic";

export async function GET() {
  let databaseStatus: "ok" | "unreachable" | "public_only" | "not_configured" = supabaseConfigured
    ? "ok"
    : supabasePublicConfigured
      ? "public_only"
      : "not_configured";

  if (supabaseConfigured) {
    try {
      const admin = createAdminClient();
      const { error } = await admin
        .from("fragrances")
        .select("id", { head: true, count: "exact" })
        .limit(1)
        .abortSignal(AbortSignal.timeout(3000));

      if (error) {
        databaseStatus = "unreachable";
      }
    } catch {
      databaseStatus = "unreachable";
    }
  }

  const healthy = databaseStatus !== "unreachable";
  const checks = {
    app: healthy ? "ok" : "degraded",
    database: databaseStatus,
    payments: razorpayConfigured ? "configured" : "not_configured",
    email: emailConfigured ? "configured" : "not_configured",
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(checks, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
