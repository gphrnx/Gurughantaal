import "server-only";
import { Resend } from "resend";
import { business, emailConfigured, env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/public";
import { absoluteUrl, formatDate, formatINR } from "@/lib/utils";

const resend = emailConfigured ? new Resend(env.RESEND_API_KEY) : null;

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function emailShell({
  heading,
  bodyHtml,
  reference,
  ctaLabel,
  ctaHref,
}: {
  heading: string;
  bodyHtml: string;
  reference?: string;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
  </head>
  <body style="margin:0;background:#061322;font-family:Arial,Helvetica,sans-serif;color:#f5e5c8;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#061322;padding:28px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#0b2038;border:1px solid #c99a42;border-radius:12px;overflow:hidden;">
          <tr><td align="center" style="padding:26px 24px 20px;border-bottom:1px solid rgba(201,154,66,.35);">
            <img src="${absoluteUrl("/assets/brand/vasudhaiva-logo.png")}" width="180" alt="Gurughantaal · Vasudhaiva" style="display:block;max-width:180px;height:auto;" />
            <p style="margin:8px 0 0;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#d4a653;">Gurughantaal · ${business.name}</p>
          </td></tr>
          <tr><td style="padding:28px 26px 12px;">
            <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-weight:500;font-size:28px;line-height:1.2;color:#f7dfa4;">${heading}</h1>
            ${bodyHtml}
            ${
              reference
                ? `<p style="margin:20px 0;padding:12px 14px;border:1px solid rgba(201,154,66,.35);border-radius:8px;background:#071728;font-size:13px;color:#f7dfa4;">Order Reference: <strong>${escapeHtml(reference)}</strong></p>`
                : ""
            }
            ${
              ctaHref && ctaLabel
                ? `<p style="margin:24px 0 12px;"><a href="${escapeHtml(ctaHref)}" style="display:inline-block;border-radius:999px;background:#e7b65a;padding:13px 22px;color:#061322;font-weight:700;text-decoration:none;font-size:14px;">${escapeHtml(ctaLabel)}</a></p>`
                : ""
            }
          </td></tr>
          <tr><td align="center" style="padding:22px 26px 28px;border-top:1px solid rgba(201,154,66,.25);">
            <p style="margin:0 0 4px;font-family:Georgia,'Times New Roman',serif;font-size:20px;color:#f7dfa4;">Vasudhaiva Kutumbakam</p>
            <p style="margin:0;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#f5e5c8;opacity:.55;">The World Is One Family</p>
            <p style="margin:14px 0 0;font-size:11px;line-height:1.6;color:#f5e5c8;opacity:.45;">This is a transactional message from Gurughantaal (${business.name}). Please do not reply with payment credentials.</p>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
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
      bodyHtml: [
        `We have received your ${escapeHtml(enquiryType)} enquiry and our team will review it shortly.`,
        "Please keep the reference below for your records. If you need to add anything, reply to this email and include the reference.",
      ]
        .map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#f5e5c8;opacity:.85;">${p}</p>`)
        .join(""),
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
  | "payment_failure"
  | "payment_pending"
  | "shipment_confirmation"
  | "delivery_confirmation"
  | "cancellation"
  | "refund_initiated"
  | "refund_completed"
  | "password_recovery"
  | "low_stock_alert"
  | "out_of_stock_alert";

export function renderLowStockAlertEmailHtml({
  alertType,
  productName,
  sku,
  packLabel,
  sellableStock,
  threshold,
}: {
  alertType: "low_stock" | "out_of_stock";
  productName: string;
  sku: string;
  packLabel: string;
  sellableStock: number;
  threshold: number;
}) {
  const isOut = alertType === "out_of_stock";
  const heading = isOut ? "Out-of-stock alert" : "Low-stock alert";
  const bodyHtml = [
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#f5e5c8;opacity:.85;">${escapeHtml(
      isOut
        ? `${productName} (${packLabel}) has reached 0 sellable units and can no longer be purchased on the storefront.`
        : `${productName} (${packLabel}) has fallen to or below its configured low-stock threshold.`,
    )}</p>`,
    `<div style="margin:16px 0;padding:14px 16px;border:1px solid rgba(201,154,66,.35);border-radius:8px;background:#071728;">
      <p style="margin:0 0 6px;font-size:13px;color:#f7dfa4;"><strong>${escapeHtml(productName)}</strong> · ${escapeHtml(packLabel)}</p>
      <p style="margin:0 0 4px;font-size:12px;color:#f5e5c8;opacity:.8;">SKU: <code>${escapeHtml(sku)}</code></p>
      <p style="margin:0 0 4px;font-size:12px;color:#f5e5c8;opacity:.8;">Sellable Stock: <strong>${sellableStock}</strong></p>
      <p style="margin:0;font-size:12px;color:#f5e5c8;opacity:.8;">Configured Threshold: <strong>${threshold}</strong></p>
    </div>`,
  ].join("");

  return emailShell({
    heading,
    bodyHtml,
    ctaLabel: "Open Admin Inventory",
    ctaHref: absoluteUrl("/admin/inventory"),
  });
}

export type OrderEmailItem = {
  productName: string;
  variantLabel: string;
  quantity: number;
  lineTotalPaise: number;
};

export type OrderEmailAddress = {
  fullName: string;
  phone?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
};

export type OrderEmailShipment = {
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  estimatedDeliveryFrom?: string | null;
  estimatedDeliveryTo?: string | null;
};

export function renderOrderEmailHtml({
  heading,
  introParagraphs,
  orderNumber,
  items,
  subtotalPaise,
  discountPaise,
  shippingPaise,
  totalPaise,
  address,
  shipment,
  refundAmountPaise,
  refundReference,
  ctaLabel,
  ctaHref,
}: {
  heading: string;
  introParagraphs: string[];
  orderNumber: string;
  items: OrderEmailItem[];
  subtotalPaise: number;
  discountPaise?: number;
  shippingPaise: number;
  totalPaise: number;
  address?: OrderEmailAddress | null;
  shipment?: OrderEmailShipment | null;
  refundAmountPaise?: number | null;
  refundReference?: string | null;
  ctaLabel?: string;
  ctaHref?: string;
}) {
  const introHtml = introParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#f5e5c8;opacity:.85;">${escapeHtml(p)}</p>`,
    )
    .join("");

  const itemsHtml =
    items.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border:1px solid rgba(201,154,66,.3);border-radius:8px;background:#071728;border-collapse:collapse;">
          <tr>
            <th align="left" style="padding:10px 12px;font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;border-bottom:1px solid rgba(201,154,66,.25);">Item</th>
            <th align="center" style="padding:10px 8px;font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;border-bottom:1px solid rgba(201,154,66,.25);">Qty</th>
            <th align="right" style="padding:10px 12px;font-size:11px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;border-bottom:1px solid rgba(201,154,66,.25);">Amount</th>
          </tr>
          ${items
            .map(
              (item) => `<tr>
                <td style="padding:10px 12px;font-size:13px;color:#f5e5c8;border-bottom:1px solid rgba(201,154,66,.12);">
                  <strong>${escapeHtml(item.productName)}</strong><br />
                  <span style="font-size:11px;color:#f5e5c8;opacity:.65;">${escapeHtml(item.variantLabel)}</span>
                </td>
                <td align="center" style="padding:10px 8px;font-size:13px;color:#f5e5c8;border-bottom:1px solid rgba(201,154,66,.12);">${item.quantity}</td>
                <td align="right" style="padding:10px 12px;font-size:13px;color:#f7dfa4;border-bottom:1px solid rgba(201,154,66,.12);">${escapeHtml(formatINR(item.lineTotalPaise))}</td>
              </tr>`,
            )
            .join("")}
          <tr>
            <td colspan="2" align="right" style="padding:8px 12px 4px;font-size:12px;color:#f5e5c8;opacity:.7;">Subtotal</td>
            <td align="right" style="padding:8px 12px 4px;font-size:12px;color:#f5e5c8;">${escapeHtml(formatINR(subtotalPaise))}</td>
          </tr>
          ${
            discountPaise && discountPaise > 0
              ? `<tr>
                  <td colspan="2" align="right" style="padding:4px 12px;font-size:12px;color:#93d8b0;">Discount</td>
                  <td align="right" style="padding:4px 12px;font-size:12px;color:#93d8b0;">−${escapeHtml(formatINR(discountPaise))}</td>
                </tr>`
              : ""
          }
          <tr>
            <td colspan="2" align="right" style="padding:4px 12px;font-size:12px;color:#f5e5c8;opacity:.7;">Shipping</td>
            <td align="right" style="padding:4px 12px;font-size:12px;color:#f5e5c8;">${shippingPaise === 0 ? "Free" : escapeHtml(formatINR(shippingPaise))}</td>
          </tr>
          <tr>
            <td colspan="2" align="right" style="padding:10px 12px;font-size:14px;font-weight:700;color:#f7dfa4;border-top:1px solid rgba(201,154,66,.25);">Order Total (incl. GST)</td>
            <td align="right" style="padding:10px 12px;font-size:14px;font-weight:700;color:#f7dfa4;border-top:1px solid rgba(201,154,66,.25);">${escapeHtml(formatINR(totalPaise))}</td>
          </tr>
        </table>`
      : "";

  const refundHtml =
    refundAmountPaise && refundAmountPaise > 0
      ? `<div style="margin:16px 0;padding:12px 14px;border:1px solid rgba(201,154,66,.35);border-radius:8px;background:#071728;">
          <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;">Refund Details</p>
          <p style="margin:0;font-size:14px;color:#f7dfa4;">Amount: <strong>${escapeHtml(formatINR(refundAmountPaise))}</strong></p>
          ${refundReference ? `<p style="margin:4px 0 0;font-size:12px;color:#f5e5c8;opacity:.75;">Reference: ${escapeHtml(refundReference)}</p>` : ""}
        </div>`
      : "";

  const shipmentHtml =
    shipment && (shipment.courierName || shipment.trackingNumber || shipment.trackingUrl)
      ? `<div style="margin:16px 0;padding:12px 14px;border:1px solid rgba(201,154,66,.35);border-radius:8px;background:#071728;">
          <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;">Shipping &amp; Tracking</p>
          ${shipment.courierName ? `<p style="margin:0 0 4px;font-size:13px;color:#f5e5c8;">Courier: <strong>${escapeHtml(shipment.courierName)}</strong></p>` : ""}
          ${shipment.trackingNumber ? `<p style="margin:0 0 4px;font-size:13px;color:#f5e5c8;">Tracking Number: <strong>${escapeHtml(shipment.trackingNumber)}</strong></p>` : ""}
          ${
            shipment.estimatedDeliveryFrom || shipment.estimatedDeliveryTo
              ? `<p style="margin:0 0 4px;font-size:12px;color:#f5e5c8;opacity:.78;">Estimated Delivery: ${escapeHtml(
                  shipment.estimatedDeliveryFrom ? formatDate(shipment.estimatedDeliveryFrom) : "—",
                )}${shipment.estimatedDeliveryTo ? ` – ${escapeHtml(formatDate(shipment.estimatedDeliveryTo))}` : ""}</p>`
              : ""
          }
          ${
            shipment.trackingUrl
              ? `<p style="margin:8px 0 0;font-size:13px;"><a href="${escapeHtml(shipment.trackingUrl)}" style="color:#e7b65a;text-decoration:underline;">Track your shipment</a></p>`
              : ""
          }
        </div>`
      : "";

  const addressHtml = address
    ? `<div style="margin:16px 0;padding:12px 14px;border:1px solid rgba(201,154,66,.25);border-radius:8px;background:#071728;">
        <p style="margin:0 0 6px;font-size:12px;text-transform:uppercase;letter-spacing:.12em;color:#d4a653;">Delivery Address</p>
        <p style="margin:0;font-size:13px;line-height:1.55;color:#f5e5c8;opacity:.85;">
          ${escapeHtml(address.fullName)}<br />
          ${escapeHtml(address.line1)}${address.line2 ? `, ${escapeHtml(address.line2)}` : ""}<br />
          ${escapeHtml(address.city)}, ${escapeHtml(address.state)} ${escapeHtml(address.postalCode)}
          ${address.phone ? `<br />Phone: ${escapeHtml(address.phone)}` : ""}
        </p>
      </div>`
    : "";

  return emailShell({
    heading: escapeHtml(heading),
    bodyHtml: `${introHtml}${refundHtml}${shipmentHtml}${itemsHtml}${addressHtml}`,
    reference: orderNumber,
    ctaLabel,
    ctaHref,
  });
}

export type DispatchNotificationResult = {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  attempts?: number;
};

export async function dispatchIdempotentNotification({
  eventKey,
  template,
  recipient,
  orderId = null,
  subject,
  html,
  metadata = {},
  maxAttempts = 3,
  retryDelayMs = 250,
  forceRetry = false,
}: {
  eventKey: string;
  template: NotificationTemplate;
  recipient: string;
  orderId?: string | null;
  subject: string;
  html: string;
  metadata?: Record<string, unknown>;
  maxAttempts?: number;
  retryDelayMs?: number;
  forceRetry?: boolean;
}): Promise<DispatchNotificationResult> {
  const admin = createAdminClient();
  const safeMetadata = {
    ...metadata,
    subject: subject.slice(0, 200),
  };

  // 1. Check existing notification log for idempotency
  const { data: existing } = await admin
    .from("notification_logs")
    .select("id, status, attempts")
    .eq("event_key", eventKey)
    .maybeSingle();

  if (existing?.status === "sent") {
    return { sent: false, skipped: true, reason: "already_sent", attempts: existing.attempts };
  }

  if (existing && !forceRetry && existing.status === "pending") {
    return { sent: false, skipped: true, reason: "in_progress", attempts: existing.attempts };
  }

  let logId = existing?.id as string | undefined;
  let attempts = Number(existing?.attempts ?? 0);

  if (!logId) {
    const { data: inserted, error: insertError } = await admin
      .from("notification_logs")
      .insert({
        event_key: eventKey,
        template,
        recipient,
        status: "pending",
        attempts: 0,
        order_id: orderId,
        metadata: safeMetadata,
      })
      .select("id, attempts")
      .single();

    if (insertError) {
      // Unique violation under concurrent execution: skip duplicate
      if (insertError.code === "23505") {
        return { sent: false, skipped: true, reason: "duplicate_concurrent" };
      }
      console.error("[notifications] Could not create notification log", {
        code: insertError.code,
      });
    } else {
      logId = inserted.id;
      attempts = inserted.attempts;
    }
  } else {
    await admin
      .from("notification_logs")
      .update({
        status: "pending",
        metadata: safeMetadata,
      })
      .eq("id", logId);
  }

  if (!resend || !emailConfigured) {
    attempts += 1;
    if (logId) {
      await admin
        .from("notification_logs")
        .update({
          status: "failed",
          attempts,
          last_error: "EMAIL_NOT_CONFIGURED: RESEND_API_KEY or EMAIL_FROM missing.",
        })
        .eq("id", logId);
    }
    return { sent: false, reason: "email_not_configured", attempts };
  }

  let lastErrorMessage = "Unknown email delivery error";
  const totalTries = Math.max(1, maxAttempts);

  for (let i = 0; i < totalTries; i += 1) {
    attempts += 1;
    try {
      const { error } = await resend.emails.send({
        from: env.EMAIL_FROM!,
        to: recipient,
        replyTo: env.EMAIL_REPLY_TO || undefined,
        subject,
        html,
      });

      if (!error) {
        if (logId) {
          await admin
            .from("notification_logs")
            .update({
              status: "sent",
              attempts,
              last_error: null,
              sent_at: new Date().toISOString(),
            })
            .eq("id", logId);
        }
        return { sent: true, attempts };
      }

      lastErrorMessage = error.message || "Resend returned an error";
    } catch (err) {
      lastErrorMessage = err instanceof Error ? err.message : "Resend transport error";
    }

    if (i < totalTries - 1 && retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (i + 1)));
    }
  }

  if (logId) {
    await admin
      .from("notification_logs")
      .update({
        status: "failed",
        attempts,
        last_error: lastErrorMessage.slice(0, 500),
      })
      .eq("id", logId);
  }

  return { sent: false, reason: "send_failed", attempts };
}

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
      heading: escapeHtml(heading),
      bodyHtml: paragraphs
        .map(
          (p) =>
            `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#f5e5c8;opacity:.85;">${escapeHtml(p)}</p>`,
        )
        .join(""),
      reference,
      ctaLabel,
      ctaHref,
    }),
  });
  if (error) throw new Error(error.message);
  return { sent: true as const };
}
