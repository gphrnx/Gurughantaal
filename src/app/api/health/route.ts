import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const checks = {
    app: "ok",
    database: process.env.NEXT_PUBLIC_SUPABASE_URL ? "configured" : "not_configured",
    payments: process.env.RAZORPAY_KEY_ID ? "configured" : "not_configured",
    email: process.env.RESEND_API_KEY ? "configured" : "not_configured",
    timestamp: new Date().toISOString(),
  };

  return NextResponse.json(checks, {
    status: 200,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
