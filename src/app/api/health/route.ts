import { NextResponse } from "next/server";
import {
  emailConfigured,
  razorpayConfigured,
  supabaseConfigured,
  supabasePublicConfigured,
} from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks = {
    app: "ok",
    database: supabaseConfigured
      ? "configured"
      : supabasePublicConfigured
        ? "public_only"
        : "not_configured",
    payments: razorpayConfigured ? "configured" : "not_configured",
    email: emailConfigured ? "configured" : "not_configured",
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(checks, {
    status: 200,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
