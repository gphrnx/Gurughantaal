import { NextResponse } from "next/server";
import { contactFormSchema } from "@/lib/validation/contact";
import { supabaseConfigured } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import { jsonError, jsonOk, readJsonLimited } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  clientIpFromHeaders,
  generateEnquiryReference,
  hashRateLimitKey,
  isSameOrigin,
} from "@/lib/security";
import { sendEnquiryAcknowledgement } from "@/lib/notifications/email";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return jsonError("Invalid request origin.", 403);
  }

  let body: unknown;
  try {
    body = await readJsonLimited(request, 32 * 1024);
  } catch (error) {
    if (error instanceof Error && error.message === "REQUEST_TOO_LARGE") {
      return jsonError("Request is too large.", 413);
    }
    return jsonError("Invalid request format.", 415);
  }

  const parsed = contactFormSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Please check the form and try again.", 422, {
      fields: parsed.error.flatten().fieldErrors,
    });
  }

  // Honeypot field: return a neutral response to automated submissions.
  if (parsed.data.website) {
    return jsonOk({ message: "Your message has been received.", reference: null });
  }

  if (!supabaseConfigured) {
    return jsonError(
      "Our enquiry service is not configured yet. Please try again once the store is live.",
      503,
    );
  }

  const ip = clientIpFromHeaders(request.headers);
  const ipHash = hashRateLimitKey(`contact:ip:${ip}`);
  const emailHash = hashRateLimitKey(`contact:email:${parsed.data.email}`);

  const [ipLimit, emailLimit] = await Promise.all([
    consumeRateLimit({
      key: ipHash,
      scope: "contact_ip",
      limit: 5,
      windowSeconds: 15 * 60,
    }),
    consumeRateLimit({
      key: emailHash,
      scope: "contact_email",
      limit: 3,
      windowSeconds: 60 * 60,
    }),
  ]);

  if (!ipLimit.allowed || !emailLimit.allowed) {
    return jsonError(
      "Too many enquiries have been submitted. Please wait a little while before trying again.",
      429,
      { retryAfter: Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds) },
    );
  }

  const admin = createAdminClient();
  const reference = generateEnquiryReference();
  const { data, error } = await admin
    .from("contact_enquiries")
    .insert({
      reference,
      full_name: parsed.data.fullName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      enquiry_type: parsed.data.enquiryType,
      message: parsed.data.message,
      consent_at: new Date().toISOString(),
      status: "new",
      source: "website",
      ip_hash: ipHash,
      user_agent: (request.headers.get("user-agent") || "").slice(0, 500),
    })
    .select("id, reference")
    .single();

  if (error) {
    console.error("[contact] Failed to persist enquiry", { code: error.code });
    return jsonError("We could not save your enquiry. Please try again.", 500);
  }

  // Email delivery is best-effort and must never invalidate a persisted enquiry.
  void sendEnquiryAcknowledgement({
    to: parsed.data.email,
    name: parsed.data.fullName,
    reference: data.reference,
    enquiryType: parsed.data.enquiryType,
  }).catch((notificationError) => {
    console.error("[contact] Acknowledgement email failed", {
      message: notificationError instanceof Error ? notificationError.message : "unknown",
    });
  });

  return jsonOk({
    message: "Your message has been received. Our team will review it shortly.",
    reference: data.reference,
  });
}

export function GET() {
  return NextResponse.json({ ok: false, message: "Method not allowed." }, { status: 405 });
}
