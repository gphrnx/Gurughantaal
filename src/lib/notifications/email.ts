import "server-only";
import { Resend } from "resend";
import { business, emailConfigured, env } from "@/lib/env";
import { absoluteUrl } from "@/lib/utils";

const resend = emailConfigured ? new Resend(env.RESEND_API_KEY) : null;

function emailShell({
  heading,
  paragraphs,
  reference,
  ctaLabel,
  ctaHref,
}: {
  heading: string;
  paragraphs: string[];
  reference?: string;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#061322;font-family:Arial,Helvetica,sans-serif;color:#f5e5c8;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#061322;padding:28px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#0b2038;border:1px solid #c99a42;border-radius:12px;overflow:hidden;">
          <tr><td align="center" style="padding:26px 24px 20px;border-bottom:1px solid rgba(201,154,66,.35);">
            <img src="${absoluteUrl("/assets/brand/vasudhaiva-logo.png")}" width="180" alt="Vasudhaiva" style="display:block;max-width:180px;height:auto;" />
          </td></tr>
          <tr><td style="padding:30px 30px 10px;">
            <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-weight:500;font-size:30px;line-height:1.15;color:#f7dfa4;">${heading}</h1>
            ${paragraphs.map((paragraph) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#f5e5c8;opacity:.82;">${paragraph}</p>`).join("")}
            ${
              reference
                ? `<p style="margin:22px 0;padding:12px 14px;border:1px solid rgba(201,154,66,.35);border-radius:8px;background:#071728;font-size:13px;color:#f7dfa4;">Reference: <strong>${reference}</strong></p>`
                : ""
            }
            ${
              ctaHref && ctaLabel
                ? `<p style="margin:26px 0 12px;"><a href="${ctaHref}" style="display:inline-block;border-radius:999px;background:#e7b65a;padding:13px 22px;color:#061322;font-weight:700;text-decoration:none;font-size:14px;">${ctaLabel}</a></p>`
                : ""
            }
          </td></tr>
          <tr><td align="center" style="padding:24px 30px 30px;border-top:1px solid rgba(201,154,66,.25);">
            <p style="margin:0 0 4px;font-family:Georgia,'Times New Roman',serif;font-size:20px;color:#f7dfa4;">Vasudhaiva Kutumbakam</p>
            <p style="margin:0;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#f5e5c8;opacity:.55;">The World Is One Family</p>
            <p style="margin:14px 0 0;font-size:11px;line-height:1.6;color:#f5e5c8;opacity:.45;">This is a transactional message from ${business.name}. Please do not reply with payment credentials.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export async function sendEnquiryAcknowledgement({
  to,
  name,
  reference,
  enquiryType,
}: {
  to: string;
  name: string;
  reference: string;
  enquiryType: string;
}) {
  if (!resend || !emailConfigured) {
    return { sent: false, reason: "email_not_configured" as const };
  }

  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM!,
    to,
    replyTo: env.EMAIL_REPLY_TO || undefined,
    subject: `We received your enquiry — ${reference}`,
    html: emailShell({
      heading: `Thank you, ${escapeHtml(name.split(" ")[0] || "friend")}.`,
      paragraphs: [
        `We have received your ${escapeHtml(enquiryType)} enquiry and our team will review it shortly.`,
        "Please keep the reference below for your records. If you need to add anything, reply to this email and include the reference.",
      ],
      reference,
      ctaLabel: "Visit Vasudhaiva",
      ctaHref: absoluteUrl("/"),
    }),
  });

  if (error) throw new Error(error.message);
  return { sent: true as const };
}

export type NotificationTemplate =
  | "order_confirmation"
  | "payment_confirmation"
  | "shipment_confirmation"
  | "delivery_confirmation"
  | "cancellation"
  | "refund_confirmation"
  | "password_recovery";

export async function sendTransactionalEmail({
  to,
  subject,
  heading,
  paragraphs,
  reference,
  ctaLabel,
  ctaHref,
}: {
  to: string;
  subject: string;
  heading: string;
  paragraphs: string[];
  reference?: string;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  if (!resend || !emailConfigured) {
    return { sent: false, reason: "email_not_configured" as const };
  }
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM!,
    to,
    replyTo: env.EMAIL_REPLY_TO || undefined,
    subject,
    html: emailShell({
      heading,
      paragraphs: paragraphs.map(escapeHtml),
      reference,
      ctaLabel,
      ctaHref,
    }),
  });
  if (error) throw new Error(error.message);
  return { sent: true as const };
}
