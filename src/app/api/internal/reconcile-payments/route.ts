import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { env, razorpayConfigured, supabaseConfigured } from "@/lib/env";
import { runPaymentReconciliation } from "@/lib/payments/reconciliation";

export const runtime = "nodejs";

function isAuthorizedCron(request: Request): boolean {
  const secret = env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) return false;

  const left = Buffer.from(secret);
  const right = Buffer.from(token);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ ok: false, message: "Unauthorized." }, { status: 401 });
  }
  if (!supabaseConfigured || !razorpayConfigured) {
    return NextResponse.json({ ok: false, message: "Not configured." }, { status: 503 });
  }

  try {
    const report = await runPaymentReconciliation({
      workerId: `cron-${Date.now()}`,
      limit: 20,
      staleSeconds: 120,
    });
    return NextResponse.json({ ok: true, report });
  } catch (error) {
    console.error("[internal/reconcile-payments] Failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return NextResponse.json({ ok: false, message: "Reconciliation failed." }, { status: 500 });
  }
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
