import "server-only";
import { emailConfigured, env } from "@/lib/env";
import {
  dispatchIdempotentNotification,
  renderLowStockAlertEmailHtml,
} from "@/lib/notifications/email";
import { createAdminClient } from "@/lib/supabase/public";

type PendingAlertRow = {
  id: string;
  variant_id: string;
  alert_type: "low_stock" | "out_of_stock";
  status: "active" | "acknowledged" | "resolved";
  sellable_at_trigger: number;
  threshold_at_trigger: number;
  email_status: string;
  product_variants:
    | {
        sku: string;
        pack_label: string;
        stock_available: number;
        stock_reserved: number;
        low_stock_threshold: number;
        products:
          | {
              fragrances:
                | { english_name: string }
                | Array<{ english_name: string }>
                | null;
            }
          | Array<{
              fragrances:
                | { english_name: string }
                | Array<{ english_name: string }>
                | null;
            }>
          | null;
      }
    | Array<{
        sku: string;
        pack_label: string;
        stock_available: number;
        stock_reserved: number;
        low_stock_threshold: number;
        products:
          | {
              fragrances:
                | { english_name: string }
                | Array<{ english_name: string }>
                | null;
            }
          | Array<{
              fragrances:
                | { english_name: string }
                | Array<{ english_name: string }>
                | null;
            }>
          | null;
      }>
    | null;
};

export async function processPendingLowStockAlerts({
  includeFailed = false,
  limit = 20,
}: {
  includeFailed?: boolean;
  limit?: number;
} = {}) {
  const admin = createAdminClient();
  const statuses = includeFailed ? ["pending", "failed"] : ["pending"];

  const { data: alerts, error } = await admin
    .from("low_stock_alerts")
    .select(
      `id, variant_id, alert_type, status, sellable_at_trigger, threshold_at_trigger, email_status,
       product_variants!inner(sku, pack_label, stock_available, stock_reserved, low_stock_threshold,
         products!inner(fragrances(english_name))
       )`,
    )
    .eq("status", "active")
    .in("email_status", statuses)
    .order("triggered_at", { ascending: true })
    .limit(limit);

  if (error || !alerts || alerts.length === 0) {
    return { processed: 0, sent: 0, failed: 0, notConfigured: 0 };
  }

  const recipient = env.BUSINESS_NOTIFICATION_EMAIL?.trim() || "";
  if (!emailConfigured || !recipient) {
    const ids = alerts.map((a) => a.id);
    await admin
      .from("low_stock_alerts")
      .update({
        email_status: "not_configured",
        last_error: "RESEND_API_KEY, EMAIL_FROM, or BUSINESS_NOTIFICATION_EMAIL not configured.",
      })
      .in("id", ids);

    return {
      processed: alerts.length,
      sent: 0,
      failed: 0,
      notConfigured: alerts.length,
    };
  }

  let sent = 0;
  let failed = 0;

  for (const row of alerts as unknown as PendingAlertRow[]) {
    const variant = Array.isArray(row.product_variants)
      ? row.product_variants[0]
      : row.product_variants;
    const product = variant
      ? Array.isArray(variant.products)
        ? variant.products[0]
        : variant.products
      : null;
    const fragrance = product
      ? Array.isArray(product.fragrances)
        ? product.fragrances[0]
        : product.fragrances
      : null;

    const productName = fragrance?.english_name || variant?.sku || "Product";
    const sku = variant?.sku || row.variant_id;
    const packLabel = variant?.pack_label || "";
    const sellableStock = variant
      ? Math.max(0, Number(variant.stock_available) - Number(variant.stock_reserved))
      : row.sellable_at_trigger;
    const threshold = variant
      ? Number(variant.low_stock_threshold)
      : row.threshold_at_trigger;

    const eventKey = `low_stock_alert:${row.id}:${row.alert_type}`;
    const subject =
      row.alert_type === "out_of_stock"
        ? `[Gurughantaal] Out of Stock: ${productName} (${sku})`
        : `[Gurughantaal] Low Stock (${sellableStock} left): ${productName} (${sku})`;

    const html = renderLowStockAlertEmailHtml({
      alertType: row.alert_type,
      productName,
      sku,
      packLabel,
      sellableStock,
      threshold,
    });

    const result = await dispatchIdempotentNotification({
      eventKey,
      template: row.alert_type === "out_of_stock" ? "out_of_stock_alert" : "low_stock_alert",
      recipient,
      subject,
      html,
      metadata: {
        alertId: row.id,
        variantId: row.variant_id,
        sku,
        alertType: row.alert_type,
        sellableStock,
        threshold,
      },
      forceRetry: includeFailed,
    });

    const { data: logRow } = await admin
      .from("notification_logs")
      .select("id, last_error")
      .eq("event_key", eventKey)
      .maybeSingle();

    if (result.sent || result.reason === "already_sent") {
      sent += 1;
      await admin
        .from("low_stock_alerts")
        .update({
          email_status: "sent",
          last_error: null,
          notification_log_id: logRow?.id ?? null,
        })
        .eq("id", row.id);
    } else if (result.reason === "email_not_configured") {
      await admin
        .from("low_stock_alerts")
        .update({
          email_status: "not_configured",
          last_error: "RESEND_API_KEY or EMAIL_FROM not configured.",
          notification_log_id: logRow?.id ?? null,
        })
        .eq("id", row.id);
    } else if (!result.skipped) {
      failed += 1;
      await admin
        .from("low_stock_alerts")
        .update({
          email_status: "failed",
          last_error: logRow?.last_error || "Email delivery failed.",
          notification_log_id: logRow?.id ?? null,
        })
        .eq("id", row.id);
    }
  }

  return { processed: alerts.length, sent, failed, notConfigured: 0 };
}
