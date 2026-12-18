"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentProfile, createAuthClient } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { env, razorpayConfigured } from "@/lib/env";
import { executeAdminRefund } from "@/lib/payments/refunds";
import type { NotificationTemplate } from "@/lib/notifications/email";
import { processPendingLowStockAlerts } from "@/lib/notifications/inventory-alerts";
import { sendOrderEventEmail } from "@/lib/notifications/order-emails";
import {
  couponDiscountValue,
  gstinMatchesSellerState,
  isSafeLocalAssetPath,
  isUuid,
  isValidCouponCode,
  isValidSlug,
  normaliseCouponCode,
  normaliseSlug,
  parseBannerText,
  parseIstDateTime,
  parseOptionalEmail,
  parseOptionalGstin,
  parsePinCodes,
  parsePinPrefixes,
  parsePositiveGrams,
  parseShippingPaise,
  parseSocialLinks,
  parseTaxConfig,
  parseUuidArray,
  rupeesToPaise,
  sniffImageType,
} from "@/lib/admin/validation";
import type { FulfilmentStatus, ProductType } from "@/lib/types";

const productStatuses = ["draft", "published", "archived"] as const;
const productTypes = ["agarbatti", "dhupbatti"] as const;
const fulfilmentStatuses = [
  "pending_confirmation",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
] as const;
const enquiryStatuses = ["new", "in_progress", "resolved", "closed", "spam"] as const;
const contentStatuses = ["draft", "published", "archived"] as const;

async function requireStaffClient() {
  const supabase = await createAuthClient();
  if (!supabase) redirect("/admin?error=not_configured");
  const context = await getCurrentProfile();
  if (!context?.isAdmin) redirect("/login?next=/admin");
  return { supabase, context };
}

async function requireAdminClient() {
  const { supabase, context } = await requireStaffClient();
  if (!context.isSuperAdmin) redirect("/admin?error=admin_required");
  return { supabase, context };
}

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function int(formData: FormData, key: string, fallback = 0) {
  const parsed = Number.parseInt(str(formData, key), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function rupees(formData: FormData, key: string, fallbackPaiseKey: string) {
  const raw = str(formData, key);
  if (raw === "") return int(formData, fallbackPaiseKey);
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

function bool(formData: FormData, key: string) {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function oneOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

type AuthClient = Awaited<ReturnType<typeof createAuthClient>>;

async function audit(
  supabase: NonNullable<AuthClient>,
  action: string,
  entityType: string,
  entityId: string | null,
  after?: Record<string, unknown>,
) {
  // Audit logging must never hide a successful business change. The RPC
  // re-checks the caller's role and is skipped if the migration is not applied.
  await supabase.rpc("log_admin_action", {
    p_action: action,
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_before: null,
    p_after: after ?? null,
  });
}

async function productIsPublishable(
  supabase: NonNullable<AuthClient>,
  productId: string,
) {
  const { data } = await supabase
    .from("product_variants")
    .select("id, price_paise, active")
    .eq("product_id", productId)
    .eq("active", true)
    .gt("price_paise", 0)
    .limit(1);
  return Boolean(data && data.length > 0);
}

const imageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};
const maxImageBytes = 5 * 1024 * 1024;

export async function updateProductAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const id = str(formData, "id");
  if (!id) redirect("/admin/products?error=missing_product");

  const status = oneOf(str(formData, "status"), productStatuses, "draft");
  const productTypeRaw = str(formData, "productType");
  const productType: ProductType | null = productTypeRaw
    ? oneOf(productTypeRaw, productTypes, "agarbatti")
    : null;

  const patch: Record<string, unknown> = {
    category_id: str(formData, "categoryId") || null,
    short_description: str(formData, "shortDescription") || null,
    description: str(formData, "description") || null,
    product_type: productType,
    status,
    featured: bool(formData, "featured"),
    fragrance_profile: str(formData, "fragranceProfile") || null,
    ingredients: str(formData, "ingredients") || null,
    how_to_use: str(formData, "howToUse") || null,
    safety_guidance: str(formData, "safetyGuidance") || null,
    net_quantity: str(formData, "netQuantity") || null,
    hsn_code: str(formData, "hsnCode") || null,
    country_of_origin: str(formData, "countryOfOrigin") || null,
    manufacturer_name: str(formData, "manufacturerName") || null,
    manufacturer_address: str(formData, "manufacturerAddress") || null,
    packer_name: str(formData, "packerName") || null,
    packer_address: str(formData, "packerAddress") || null,
    consumer_care: str(formData, "consumerCare") || null,
    seo_title: str(formData, "seoTitle") || null,
    seo_description: str(formData, "seoDescription") || null,
  };

  if (status === "published" && !(await productIsPublishable(supabase, id))) {
    redirect(`/admin/products/${id}?error=not_publishable`);
  }

  if (status === "published") {
    patch.published_at = new Date().toISOString();
    patch.archived_at = null;
  } else if (status === "archived") {
    patch.archived_at = new Date().toISOString();
  } else {
    patch.published_at = null;
  }

  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) redirect(`/admin/products/${id}?error=save_failed`);

  const englishName = str(formData, "englishName");
  const hindiName = str(formData, "hindiName");
  if (englishName || hindiName) {
    const { data: prodRow } = await supabase
      .from("products")
      .select("fragrance_id")
      .eq("id", id)
      .maybeSingle();
    if (prodRow?.fragrance_id) {
      const fragrancePatch: Record<string, string> = {};
      if (englishName) fragrancePatch.english_name = englishName.slice(0, 120);
      if (hindiName) fragrancePatch.hindi_name = hindiName.slice(0, 120);
      await supabase.from("fragrances").update(fragrancePatch).eq("id", prodRow.fragrance_id);
    }
  }

  await audit(supabase, "product.updated", "product", id, {
    status,
    featured: patch.featured,
    category_id: patch.category_id,
  });

  revalidatePath("/admin/products");
  revalidatePath(`/admin/products/${id}`);
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect(`/admin/products/${id}?saved=1`);
}

export async function updateVariantAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const id = str(formData, "id");
  if (!productId || !id) redirect("/admin/products?error=missing_variant");

  const sku = str(formData, "sku").toUpperCase();
  if (!sku) {
    redirect(`/admin/products/${productId}?error=missing_variant_fields`);
  }

  const mrp = Math.max(0, rupees(formData, "mrpRupees", "mrpPaise"));
  const price = Math.max(0, rupees(formData, "priceRupees", "pricePaise"));
  if (price > mrp) {
    redirect(`/admin/products/${productId}?error=price_above_mrp`);
  }

  const active = bool(formData, "active");
  if (active && price <= 0) {
    redirect(`/admin/products/${productId}?error=invalid_price`);
  }

  if (!active) {
    const { data: product } = await supabase
      .from("products")
      .select("status")
      .eq("id", productId)
      .maybeSingle();
    if (product?.status === "published") {
      const { data: remaining } = await supabase
        .from("product_variants")
        .select("id")
        .eq("product_id", productId)
        .eq("active", true)
        .gt("price_paise", 0)
        .neq("id", id)
        .limit(1);
      if (!remaining || remaining.length === 0) {
        redirect(`/admin/products/${productId}?error=not_publishable`);
      }
    }
  }

  const { error } = await supabase
    .from("product_variants")
    .update({
      sku,
      pack_label: str(formData, "packLabel") || "Pack",
      net_quantity: str(formData, "netQuantity") || null,
      weight_grams: int(formData, "weightGrams") || null,
      mrp_paise: mrp,
      price_paise: price,
      tax_rate_bps: Math.min(5000, Math.max(0, int(formData, "taxRateBps"))),
      low_stock_threshold: Math.max(0, int(formData, "lowStockThreshold", 5)),
      active,
    })
    .eq("id", id)
    .eq("product_id", productId);

  if (error) {
    const reason = error.code === "23505" ? "sku_taken" : "variant_save_failed";
    redirect(`/admin/products/${productId}?error=${reason}`);
  }
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/admin/inventory");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect(`/admin/products/${productId}?saved=variant`);
}

const manualInventoryReasons = [
  "restock",
  "adjustment",
  "correction",
  "damage",
  "return",
] as const;

export async function adjustStockAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const variantId = str(formData, "variantId");
  const mode = str(formData, "mode") === "set" ? "set" : "delta";
  const delta = int(formData, "delta");
  const targetStock = int(formData, "targetStock", -1);
  const rawReason = str(formData, "reason");
  const note = str(formData, "note");
  const returnTo = str(formData, "returnTo").startsWith("/admin/inventory")
    ? "/admin/inventory"
    : `/admin/products/${productId}`;

  if (!variantId || !isUuid(variantId)) {
    redirect(`${returnTo}?error=invalid_adjustment`);
  }

  if (!note || note.trim().length < 3) {
    redirect(`${returnTo}?error=reason_required`);
  }

  if (mode === "set") {
    if (!Number.isInteger(targetStock) || targetStock < 0) {
      redirect(`${returnTo}?error=invalid_adjustment`);
    }
    const reason = (manualInventoryReasons as readonly string[]).includes(rawReason)
      ? rawReason
      : "correction";
    const { error } = await supabase.rpc("admin_set_stock_level", {
      p_variant_id: variantId,
      p_target_stock: targetStock,
      p_reason: reason,
      p_note: note.trim(),
    });
    if (error) {
      const msg = error.message || "";
      if (msg.includes("ADJUSTMENT_REASON_REQUIRED")) redirect(`${returnTo}?error=reason_required`);
      if (msg.includes("VARIANT_NOT_FOUND")) redirect(`${returnTo}?error=variant_not_found`);
      if (msg.includes("STOCK_BELOW_RESERVED") || msg.includes("NEGATIVE_STOCK")) {
        redirect(`${returnTo}?error=stock_below_reserved`);
      }
      redirect(`${returnTo}?error=stock_update_failed`);
    }
  } else {
    if (delta === 0) {
      redirect(`${returnTo}?error=invalid_adjustment`);
    }
    const reason = (manualInventoryReasons as readonly string[]).includes(rawReason)
      ? rawReason
      : delta > 0
        ? "restock"
        : "adjustment";

    const { error } = await supabase.rpc("admin_adjust_stock", {
      p_variant_id: variantId,
      p_delta: delta,
      p_reason: reason,
      p_note: note.trim(),
    });

    if (error) {
      const msg = error.message || "";
      if (msg.includes("ADJUSTMENT_REASON_REQUIRED")) redirect(`${returnTo}?error=reason_required`);
      if (msg.includes("VARIANT_NOT_FOUND")) redirect(`${returnTo}?error=variant_not_found`);
      if (msg.includes("STOCK_BELOW_RESERVED") || msg.includes("NEGATIVE_STOCK")) {
        redirect(`${returnTo}?error=stock_below_reserved`);
      }
      redirect(`${returnTo}?error=stock_update_failed`);
    }
  }

  await processPendingLowStockAlerts().catch(() => {});

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/admin/inventory");
  revalidatePath("/admin");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect(`${returnTo}?saved=stock`);
}

export async function updateVariantInventorySettingsAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const variantId = str(formData, "variantId");
  const threshold = int(formData, "lowStockThreshold", -1);
  const costRaw = str(formData, "costRupees");
  const costPaise = costRaw ? rupeesToPaise(costRaw) : null;

  if (!variantId || !isUuid(variantId) || threshold < 0) {
    redirect("/admin/inventory?error=invalid_settings");
  }
  if (costRaw && (costPaise === null || costPaise < 0)) {
    redirect("/admin/inventory?error=invalid_cost");
  }

  const { error } = await supabase.rpc("admin_update_variant_inventory_settings", {
    p_variant_id: variantId,
    p_low_stock_threshold: threshold,
    p_cost_paise: costPaise,
  });

  if (error) {
    redirect("/admin/inventory?error=settings_update_failed");
  }

  await processPendingLowStockAlerts().catch(() => {});

  revalidatePath("/admin/inventory");
  revalidatePath("/admin");
  redirect("/admin/inventory?saved=settings");
}

export async function acknowledgeLowStockAlertAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const alertId = str(formData, "alertId");
  if (!alertId || !isUuid(alertId)) {
    redirect("/admin/inventory?error=invalid_alert");
  }

  const { error } = await supabase.rpc("admin_acknowledge_low_stock_alert", {
    p_alert_id: alertId,
  });
  if (error) {
    redirect("/admin/inventory?error=alert_ack_failed");
  }

  revalidatePath("/admin/inventory");
  revalidatePath("/admin");
  redirect("/admin/inventory?saved=alert_acknowledged");
}

export async function retryLowStockAlertEmailsAction() {
  await requireStaffClient();
  const result = await processPendingLowStockAlerts({ includeFailed: true });
  revalidatePath("/admin/inventory");
  if (result.notConfigured > 0 && result.sent === 0) {
    redirect("/admin/inventory?saved=alerts_email_not_configured");
  }
  redirect("/admin/inventory?saved=alerts_retried");
}

export async function restockReturnedItemAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  const variantId = str(formData, "variantId");
  const quantity = int(formData, "quantity", 0);
  const note = str(formData, "note");
  const returnTo = orderNumber ? `/admin/orders/${encodeURIComponent(orderNumber)}` : "/admin/inventory";

  if (!orderId || !isUuid(orderId) || !variantId || !isUuid(variantId) || quantity <= 0) {
    redirect(`${returnTo}?error=invalid_restock`);
  }
  if (!note || note.trim().length < 3) {
    redirect(`${returnTo}?error=reason_required`);
  }

  const { error } = await supabase.rpc("admin_restock_returned_item", {
    p_order_id: orderId,
    p_variant_id: variantId,
    p_quantity: quantity,
    p_note: note.trim(),
  });

  if (error) {
    const msg = error.message || "";
    if (msg.includes("RESTOCK_EXCEEDS_RETURNED_QTY")) {
      redirect(`${returnTo}?error=restock_exceeds_returned`);
    }
    if (msg.includes("ORDER_NOT_RETURNED")) {
      redirect(`${returnTo}?error=order_not_returned`);
    }
    redirect(`${returnTo}?error=restock_failed`);
  }

  await processPendingLowStockAlerts().catch(() => {});

  revalidatePath(returnTo);
  revalidatePath("/admin/inventory");
  revalidatePath("/fragrances");
  revalidatePath("/");
  redirect(`${returnTo}?saved=return_restocked`);
}

export async function bulkConfigureProductsAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productIds = formData.getAll("productId").map((v) => String(v).trim()).filter(isUuid);
  if (productIds.length === 0) {
    redirect("/admin/products/bulk?error=missing_products");
  }

  let updatedCount = 0;
  let skippedPublishCount = 0;

  for (const id of productIds) {
    const status = oneOf(str(formData, `status_${id}`), productStatuses, "draft");
    const productTypeRaw = str(formData, `productType_${id}`);
    const productType: ProductType | null = productTypeRaw
      ? oneOf(productTypeRaw, productTypes, "agarbatti")
      : null;
    const categoryId = str(formData, `categoryId_${id}`) || null;
    const featured = formData.get(`featured_${id}`) === "on";

    const variantId = str(formData, `variantId_${id}`);
    const sku = str(formData, `sku_${id}`).toUpperCase();
    const packLabel = str(formData, `packLabel_${id}`) || "Pack";
    const mrp = rupeesToPaise(str(formData, `mrpRupees_${id}`));
    const price = rupeesToPaise(str(formData, `priceRupees_${id}`));
    const taxRateBps = Math.min(5000, Math.max(0, int(formData, `taxRateBps_${id}`, 1200)));
    const variantActive = formData.get(`variantActive_${id}`) === "on";
    const targetStockRaw = str(formData, `stock_${id}`);
    const targetStock = targetStockRaw === "" ? null : Math.max(0, int(formData, `stock_${id}`, 0));

    let effectiveVariantId = variantId;

    if (sku && mrp !== null && price !== null && price <= mrp) {
      const safeActive = variantActive && price > 0;
      if (effectiveVariantId && isUuid(effectiveVariantId)) {
        const { error: vErr } = await supabase
          .from("product_variants")
          .update({
            sku,
            pack_label: packLabel,
            mrp_paise: mrp,
            price_paise: price,
            tax_rate_bps: taxRateBps,
            active: safeActive,
          })
          .eq("id", effectiveVariantId)
          .eq("product_id", id);
        if (vErr) {
          const reason = vErr.code === "23505" ? "sku_taken" : "bulk_save_failed";
          redirect(`/admin/products/bulk?error=${reason}`);
        }
      } else {
        const { data: inserted, error: insErr } = await supabase
          .from("product_variants")
          .insert({
            product_id: id,
            sku,
            pack_label: packLabel,
            mrp_paise: mrp,
            price_paise: price,
            tax_rate_bps: taxRateBps,
            stock_available: 0,
            stock_reserved: 0,
            low_stock_threshold: 5,
            active: safeActive,
            position: 0,
          })
          .select("id")
          .single();
        if (insErr) {
          const reason = insErr.code === "23505" ? "sku_taken" : "bulk_save_failed";
          redirect(`/admin/products/bulk?error=${reason}`);
        }
        effectiveVariantId = inserted.id;
      }

      if (effectiveVariantId && targetStock !== null) {
        const { data: curVar } = await supabase
          .from("product_variants")
          .select("stock_available")
          .eq("id", effectiveVariantId)
          .maybeSingle();
        const currentAvail = Number(curVar?.stock_available ?? 0);
        const delta = targetStock - currentAvail;
        if (delta !== 0) {
          const { error: stockErr } = await supabase.rpc("admin_adjust_stock", {
            p_variant_id: effectiveVariantId,
            p_delta: delta,
            p_reason: delta > 0 ? "restock" : "adjustment",
            p_note: "Bulk product configuration",
          });
          if (stockErr) {
            redirect("/admin/products/bulk?error=stock_below_reserved");
          }
        }
      }
    }

    let finalStatus = status;
    if (status === "published" && !(await productIsPublishable(supabase, id))) {
      finalStatus = "draft";
      skippedPublishCount += 1;
    }

    const patch: Record<string, unknown> = {
      category_id: categoryId,
      product_type: productType,
      featured,
      status: finalStatus,
    };
    if (finalStatus === "published") {
      patch.published_at = new Date().toISOString();
      patch.archived_at = null;
    } else if (finalStatus === "archived") {
      patch.archived_at = new Date().toISOString();
    } else {
      patch.published_at = null;
    }

    const { error: pErr } = await supabase.from("products").update(patch).eq("id", id);
    if (pErr) {
      redirect("/admin/products/bulk?error=bulk_save_failed");
    }
    updatedCount += 1;
  }

  await audit(supabase, "products.bulk_updated", "product", productIds[0], {
    updated_count: updatedCount,
    skipped_publish_count: skippedPublishCount,
  });

  revalidatePath("/admin/products");
  revalidatePath("/admin/products/bulk");
  revalidatePath("/admin/inventory");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect(
    skippedPublishCount > 0
      ? `/admin/products/bulk?saved=partial&skipped=${skippedPublishCount}`
      : "/admin/products/bulk?saved=1",
  );
}

export async function updateOrderAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  if (!orderId) redirect("/admin/orders?error=missing_order");

  const fulfilment = oneOf(
    str(formData, "fulfilmentStatus"),
    fulfilmentStatuses,
    "pending_confirmation",
  ) as FulfilmentStatus;
  const note = str(formData, "note") || null;

  if (fulfilment === "cancelled") {
    // Cancellation releases stock reservations and coupon usage. It must go
    // through the transactional RPC instead of a bare status update.
    const { error: cancelError } = await supabase.rpc("admin_cancel_order", {
      p_order_id: orderId,
      p_reason: note,
    });
    if (cancelError) {
      const reason = cancelError.message.includes("ORDER_ALREADY_PAID")
        ? "paid_order_not_cancellable"
        : "order_cancel_failed";
      redirect(`/admin/orders/${orderNumber}?error=${reason}`);
    }
    revalidatePath("/admin/orders");
    revalidatePath(`/admin/orders/${orderNumber}`);
    revalidatePath("/account/orders");
    redirect(`/admin/orders/${orderNumber}?saved=cancelled`);
  }

  const { error } = await supabase.rpc("admin_update_fulfilment", {
    p_order_id: orderId,
    p_status: fulfilment,
    p_note: note,
  });

  if (error) {
    if (error.message.includes("ORDER_NOT_PAID")) {
      const admin = createAdminClient();
      const { data: ord } = await admin
        .from("orders")
        .select("id, payment_method, fulfilment_status, confirmed_at")
        .eq("id", orderId)
        .maybeSingle();

      if (ord?.payment_method === "cod" && ord.fulfilment_status !== "cancelled") {
        const nowIso = new Date().toISOString();
        const { error: codUpdateErr } = await admin
          .from("orders")
          .update({
            fulfilment_status: fulfilment,
            confirmed_at:
              fulfilment === "confirmed" && !ord.confirmed_at ? nowIso : ord.confirmed_at,
          })
          .eq("id", orderId);

        if (!codUpdateErr) {
          await admin.from("order_status_history").insert({
            order_id: orderId,
            to_fulfilment_status: fulfilment,
            note: note || null,
          });
        } else {
          redirect(`/admin/orders/${orderNumber}?error=order_update_failed`);
        }
      } else {
        redirect(`/admin/orders/${orderNumber}?error=order_not_paid`);
      }
    } else {
      const code = error.message.includes("ORDER_RECONCILIATION_REQUIRED")
        ? "reconciliation_pending"
        : error.message.includes("INVALID_FULFILMENT_TRANSITION")
          ? "invalid_fulfilment_transition"
          : "order_update_failed";
      redirect(`/admin/orders/${orderNumber}?error=${code}`);
    }
  }

  // The RPC updates the order and attaches the note to the status-history row
  // created by the orders_status_history trigger.

  await audit(supabase, "order.fulfilment_updated", "order", orderId, {
    fulfilment_status: fulfilment,
    note,
  });

  const courierName = str(formData, "courierName");
  const trackingNumber = str(formData, "trackingNumber");
  const trackingUrl = str(formData, "trackingUrl");
  const estimatedFrom = str(formData, "estimatedDeliveryFrom") || null;
  const estimatedTo = str(formData, "estimatedDeliveryTo") || null;

  if (courierName || trackingNumber || trackingUrl || estimatedFrom || estimatedTo) {
    const shipmentStatus =
      fulfilment === "delivered"
        ? "delivered"
        : fulfilment === "shipped"
          ? "in_transit"
          : "pending";
    const { error: shipmentError } = await supabase.rpc("admin_upsert_shipment", {
      p_order_id: orderId,
      p_courier_name: courierName || null,
      p_tracking_number: trackingNumber || null,
      p_tracking_url: trackingUrl || null,
      p_status: shipmentStatus,
      p_estimated_from: estimatedFrom,
      p_estimated_to: estimatedTo,
    });
    if (shipmentError) {
      const code = shipmentError.message.includes("INVALID_TRACKING_URL")
        ? "invalid_tracking_url"
        : "shipment_update_failed";
      redirect(`/admin/orders/${orderNumber}?error=${code}`);
    }
  }

  if (fulfilment === "shipped" || fulfilment === "delivered") {
    const template = fulfilment === "shipped" ? "shipment_confirmation" : "delivery_confirmation";
    await sendOrderEventEmail({
      admin: createAdminClient(),
      orderId,
      eventKey: `${template}:${orderId}`,
      template,
    }).catch((emailError) => {
      console.error(`[admin/order] ${template} email failed`, {
        message: emailError instanceof Error ? emailError.message : "unknown",
      });
    });
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath(`/account/orders/${orderNumber}`);
  redirect(`/admin/orders/${orderNumber}?saved=1`);
}

export async function markCodPaidAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  const note = str(formData, "note") || null;
  if (!orderId || !isUuid(orderId)) redirect("/admin/orders?error=missing_order");

  const { error } = await supabase.rpc("admin_mark_cod_paid", {
    p_order_id: orderId,
    p_note: note,
  });

  if (error) {
    const admin = createAdminClient();
    const { data: ord } = await admin
      .from("orders")
      .select("id, order_number, payment_method, payment_status, fulfilment_status, total_paise")
      .eq("id", orderId)
      .maybeSingle();

    if (
      !ord ||
      ord.payment_method !== "cod" ||
      ord.fulfilment_status === "cancelled" ||
      ord.payment_status === "paid"
    ) {
      redirect(`/admin/orders/${orderNumber}?error=order_update_failed`);
    }

    const nowIso = new Date().toISOString();
    const { error: updateErr } = await admin
      .from("orders")
      .update({ payment_status: "paid", paid_at: nowIso, updated_at: nowIso })
      .eq("id", orderId);

    if (updateErr) {
      redirect(`/admin/orders/${orderNumber}?error=order_update_failed`);
    }

    await admin.from("order_status_history").insert({
      order_id: orderId,
      to_payment_status: "paid",
      note: note || "Cash on Delivery payment collected",
    });

    await audit(supabase, "order.cod_paid", "order", orderId, {
      order_number: ord.order_number,
      amount_paise: ord.total_paise,
    });
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath(`/account/orders/${orderNumber}`);
  redirect(`/admin/orders/${orderNumber}?saved=cod_paid`);
}

export async function updateEnquiryAction(formData: FormData) {
  const { supabase, context } = await requireStaffClient();
  const id = str(formData, "id");
  if (!id) redirect("/admin/enquiries?error=missing_enquiry");
  const status = oneOf(str(formData, "status"), enquiryStatuses, "new");

  const { error } = await supabase
    .from("contact_enquiries")
    .update({
      status,
      internal_notes: str(formData, "internalNotes") || null,
      assigned_to: context.user.id,
    })
    .eq("id", id);

  if (error) redirect("/admin/enquiries?error=update_failed");
  revalidatePath("/admin/enquiries");
  redirect("/admin/enquiries?saved=1");
}

export async function updateSettingsAction(formData: FormData) {
  const { supabase, context } = await requireAdminClient();

  const contactEmail = parseOptionalEmail(str(formData, "contactEmail"));
  if (contactEmail === undefined) redirect("/admin/settings?error=invalid_email");
  const bulkEmail = parseOptionalEmail(str(formData, "bulkEmail"));
  if (bulkEmail === undefined) redirect("/admin/settings?error=invalid_email");
  const gstin = parseOptionalGstin(str(formData, "gstin"));
  if (gstin === undefined) redirect("/admin/settings?error=invalid_gstin");

  const logoRaw = str(formData, "logoUrl");
  let logoUrl: string | null = null;
  if (logoRaw) {
    if (logoRaw.startsWith("/assets/")) {
      if (!isSafeLocalAssetPath(logoRaw)) redirect("/admin/settings?error=invalid_logo_url");
      logoUrl = logoRaw;
    } else {
      try {
        const parsed = new URL(logoRaw);
        const allowed =
          (parsed.protocol === "https:" || parsed.protocol === "http:") &&
          parsed.hostname.endsWith(".supabase.co") &&
          parsed.pathname.startsWith("/storage/v1/object/public/");
        if (!allowed) redirect("/admin/settings?error=invalid_logo_url");
        logoUrl = parsed.toString();
      } catch {
        redirect("/admin/settings?error=invalid_logo_url");
      }
    }
  }

  const { data: current } = await supabase
    .from("store_settings")
    .select("tax_config, social_links")
    .eq("id", true)
    .maybeSingle();

  const flatShippingPaise = parseShippingPaise(str(formData, "flatShippingPaise"), 10_000_000);
  const freeShippingThresholdPaise = parseShippingPaise(
    str(formData, "freeShippingThresholdPaise"),
    100_000_000,
  );
  const minOrderPaise = parseShippingPaise(str(formData, "minOrderPaise"), 100_000_000) ?? 0;
  const defaultEstimatedDays = str(formData, "defaultEstimatedDays").slice(0, 80) || null;
  if (flatShippingPaise === null || freeShippingThresholdPaise === null) {
    redirect("/admin/settings?error=invalid_shipping");
  }

  const taxConfig = parseTaxConfig({
    existing: current?.tax_config,
    defaultRatePercent: str(formData, "defaultTaxRatePercent"),
    sellerState: str(formData, "sellerState"),
  });

  if (!gstinMatchesSellerState(gstin, typeof taxConfig.seller_state === "string" ? taxConfig.seller_state : null)) {
    redirect("/admin/settings?error=gstin_state_mismatch");
  }

  const socialLinks = parseSocialLinks({
    instagram: str(formData, "socialInstagram"),
    facebook: str(formData, "socialFacebook"),
    youtube: str(formData, "socialYoutube"),
    x: str(formData, "socialX"),
  });

  const { error } = await supabase
    .from("store_settings")
    .update({
      business_name: str(formData, "businessName") || "Vasudhaiva",
      logo_url: logoUrl,
      contact_phone: str(formData, "contactPhone") || null,
      contact_email: contactEmail,
      bulk_email: bulkEmail,
      business_address: str(formData, "businessAddress") || null,
      business_hours: str(formData, "businessHours") || null,
      gstin,
      flat_shipping_paise: flatShippingPaise,
      free_shipping_threshold_paise: freeShippingThresholdPaise,
      min_order_paise: minOrderPaise,
      default_estimated_days: defaultEstimatedDays,
      announcement_banner: parseBannerText(str(formData, "announcementBanner")),
      tax_config: taxConfig,
      social_links: socialLinks,
      updated_by: context.user.id,
    })
    .eq("id", true);

  if (error) redirect("/admin/settings?error=save_failed");
  await audit(supabase, "settings.updated", "store_settings", "true", {
    business_name: str(formData, "businessName"),
    shipping_changed: true,
    tax_config: taxConfig,
  });
  revalidatePath("/admin/settings");
  revalidatePath("/admin/shipping");
  revalidatePath("/cart");
  revalidatePath("/checkout");
  revalidatePath("/", "layout");
  redirect("/admin/settings?saved=1");
}

export async function saveShippingZoneAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const zoneId = str(formData, "id");
  const name = str(formData, "name").slice(0, 100);
  if (name.length < 2) {
    redirect(`/admin/shipping?error=invalid_name${zoneId ? `&edit=${zoneId}` : ""}`);
  }

  const ruleMode = oneOf(str(formData, "ruleMode"), ["allow", "block"] as const, "allow");
  const chargeType = oneOf(str(formData, "chargeType"), ["flat", "weight_based"] as const, "flat");
  const priorityRaw = Number.parseInt(str(formData, "priority") || "100", 10);
  const priority = Number.isSafeInteger(priorityRaw) ? Math.min(10000, Math.max(0, priorityRaw)) : 100;

  const states = [
    ...new Set(
      formData
        .getAll("states")
        .map((value) => (typeof value === "string" ? value.trim() : ""))
        .filter(Boolean),
    ),
  ];
  const parsedPrefixes = parsePinPrefixes(str(formData, "pinPrefixes"));
  const parsedPins = parsePinCodes(str(formData, "pinCodes"));
  if (parsedPrefixes.invalid.length > 0 || parsedPins.invalid.length > 0) {
    redirect(`/admin/shipping?error=invalid_pins${zoneId ? `&edit=${zoneId}` : ""}`);
  }

  const isDefault = formData.get("isDefault") === "on";
  const active = formData.get("active") === "on";

  if (ruleMode === "allow" && !isDefault && states.length === 0 && parsedPrefixes.valid.length === 0 && parsedPins.valid.length === 0) {
    redirect(`/admin/shipping?error=missing_target${zoneId ? `&edit=${zoneId}` : ""}`);
  }
  if (ruleMode === "block" && states.length === 0 && parsedPrefixes.valid.length === 0 && parsedPins.valid.length === 0) {
    redirect(`/admin/shipping?error=missing_target${zoneId ? `&edit=${zoneId}` : ""}`);
  }

  const flatChargePaise = rupeesToPaise(str(formData, "flatChargeRupees"));
  const baseChargePaise = rupeesToPaise(str(formData, "baseChargeRupees"));
  const additionalChargePaise = rupeesToPaise(str(formData, "additionalChargeRupees"));
  const minOrderPaise = rupeesToPaise(str(formData, "minOrderRupees"));
  const freeThresholdRaw = str(formData, "freeShippingThresholdRupees");
  const freeShippingThresholdPaise = freeThresholdRaw === "" ? null : rupeesToPaise(freeThresholdRaw);
  const baseWeightGrams = parsePositiveGrams(str(formData, "baseWeightGrams"), 500);
  const additionalWeightGrams = parsePositiveGrams(str(formData, "additionalWeightGrams"), 500);

  if (
    flatChargePaise === null ||
    baseChargePaise === null ||
    additionalChargePaise === null ||
    minOrderPaise === null ||
    (freeThresholdRaw !== "" && freeShippingThresholdPaise === null) ||
    baseWeightGrams === null ||
    additionalWeightGrams === null
  ) {
    redirect(`/admin/shipping?error=invalid_charges${zoneId ? `&edit=${zoneId}` : ""}`);
  }

  const estimatedDays = str(formData, "estimatedDays").slice(0, 80) || null;

  const payload = {
    name,
    active,
    rule_mode: ruleMode,
    priority,
    states,
    pin_prefixes: parsedPrefixes.valid,
    pin_codes: parsedPins.valid,
    is_default: ruleMode === "allow" ? isDefault : false,
    charge_type: chargeType,
    flat_charge_paise: flatChargePaise,
    base_charge_paise: baseChargePaise,
    base_weight_grams: baseWeightGrams,
    additional_weight_grams: additionalWeightGrams,
    additional_charge_paise: additionalChargePaise,
    free_shipping_threshold_paise: freeShippingThresholdPaise,
    min_order_paise: minOrderPaise,
    estimated_days: estimatedDays,
  };

  if (zoneId && isUuid(zoneId)) {
    const { error } = await supabase.from("shipping_zones").update(payload).eq("id", zoneId);
    if (error) redirect(`/admin/shipping?error=save_failed&edit=${zoneId}`);
    await audit(supabase, "shipping_zone.updated", "shipping_zone", zoneId, { name, ruleMode, active });
  } else {
    const { data: created, error } = await supabase
      .from("shipping_zones")
      .insert(payload)
      .select("id")
      .single();
    if (error) redirect("/admin/shipping?error=save_failed");
    await audit(supabase, "shipping_zone.created", "shipping_zone", created?.id ?? "new", {
      name,
      ruleMode,
      active,
    });
  }

  revalidatePath("/admin/shipping");
  revalidatePath("/cart");
  revalidatePath("/checkout");
  redirect("/admin/shipping?saved=1");
}

export async function toggleShippingZoneAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const id = str(formData, "id");
  if (!isUuid(id)) redirect("/admin/shipping?error=missing_zone");
  const nextActive = str(formData, "nextActive") === "true";

  const { error } = await supabase
    .from("shipping_zones")
    .update({ active: nextActive })
    .eq("id", id);

  if (error) redirect("/admin/shipping?error=update_failed");
  await audit(supabase, "shipping_zone.toggled", "shipping_zone", id, { active: nextActive });
  revalidatePath("/admin/shipping");
  revalidatePath("/cart");
  revalidatePath("/checkout");
  redirect("/admin/shipping?saved=1");
}

export async function deleteShippingZoneAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const id = str(formData, "id");
  if (!isUuid(id)) redirect("/admin/shipping?error=missing_zone");

  const { error } = await supabase.from("shipping_zones").delete().eq("id", id);
  if (error) redirect("/admin/shipping?error=delete_failed");
  await audit(supabase, "shipping_zone.deleted", "shipping_zone", id, {});
  revalidatePath("/admin/shipping");
  revalidatePath("/cart");
  revalidatePath("/checkout");
  redirect("/admin/shipping?saved=1");
}

export async function upsertContentAction(formData: FormData) {
  const { supabase, context } = await requireAdminClient();
  const slug = str(formData, "slug").toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    redirect("/admin/content?error=invalid_slug");
  }
  const status = oneOf(str(formData, "status"), contentStatuses, "draft");

  const { error } = await supabase.from("content_pages").upsert(
    {
      slug,
      title: str(formData, "title") || slug,
      body_markdown: str(formData, "bodyMarkdown"),
      status,
      seo_title: str(formData, "seoTitle") || null,
      seo_description: str(formData, "seoDescription") || null,
      published_at: status === "published" ? new Date().toISOString() : null,
      updated_by: context.user.id,
    },
    { onConflict: "slug" },
  );

  if (error) redirect("/admin/content?error=save_failed");
  revalidatePath("/admin/content");
  redirect("/admin/content?saved=1");
}

export async function setProductStatusAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const id = str(formData, "id");
  const status = oneOf(str(formData, "status"), productStatuses, "draft");
  if (!id) redirect("/admin/products?error=missing_product");
  if (status === "published" && !(await productIsPublishable(supabase, id))) {
    redirect("/admin/products?error=not_publishable");
  }

  const patch: Record<string, unknown> = { status };
  if (status === "published") {
    patch.published_at = new Date().toISOString();
    patch.archived_at = null;
  } else if (status === "archived") {
    patch.archived_at = new Date().toISOString();
  } else {
    patch.published_at = null;
  }

  const { error } = await supabase.from("products").update(patch).eq("id", id);
  if (error) redirect("/admin/products?error=status_failed");
  revalidatePath("/admin/products");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect("/admin/products?saved=status");
}

export async function toggleFeaturedAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const id = str(formData, "id");
  const featured = bool(formData, "featured");
  if (!id) redirect("/admin/products?error=missing_product");
  const { error } = await supabase.from("products").update({ featured }).eq("id", id);
  if (error) redirect("/admin/products?error=featured_failed");
  revalidatePath("/admin/products");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath("/products/[slug]", "page");
  redirect("/admin/products?saved=featured");
}

export async function deleteProductAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const id = str(formData, "id");
  if (!id || !isUuid(id)) redirect("/admin/products?error=missing_product");

  const { data: existing } = await supabase
    .from("products")
    .select("id, slug")
    .eq("id", id)
    .maybeSingle();
  if (!existing) redirect("/admin/products?error=missing_product");

  const [{ count: orderItemCount }, { data: variants }, { data: images }] = await Promise.all([
    supabase.from("order_items").select("id", { count: "exact", head: true }).eq("product_id", id),
    supabase.from("product_variants").select("id").eq("product_id", id),
    supabase.from("product_images").select("storage_path").eq("product_id", id),
  ]);

  if ((orderItemCount ?? 0) > 0) {
    redirect("/admin/products?error=in_use");
  }

  const variantIds = (variants ?? []).map((v) => v.id);
  if (variantIds.length > 0) {
    const [{ count: reservationCount }, { count: movementCount }] = await Promise.all([
      supabase
        .from("stock_reservations")
        .select("id", { count: "exact", head: true })
        .in("variant_id", variantIds),
      supabase
        .from("inventory_movements")
        .select("id", { count: "exact", head: true })
        .in("variant_id", variantIds),
    ]);

    if ((reservationCount ?? 0) > 0) {
      redirect("/admin/products?error=in_use");
    }
    if ((movementCount ?? 0) > 0) {
      redirect("/admin/products?error=has_inventory_history");
    }

    const { error: variantDeleteError } = await supabase
      .from("product_variants")
      .delete()
      .eq("product_id", id);
    if (variantDeleteError) {
      redirect("/admin/products?error=delete_failed");
    }
  }

  const { error: productDeleteError } = await supabase.from("products").delete().eq("id", id);
  if (productDeleteError) {
    redirect("/admin/products?error=delete_failed");
  }

  const storagePaths = (images ?? [])
    .map((img) => img.storage_path)
    .filter((path): path is string => Boolean(path));
  if (storagePaths.length > 0) {
    const { error: storageError } = await supabase.storage
      .from(env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET)
      .remove(storagePaths);
    if (storageError) {
      console.error("[admin/deleteProduct] Storage object cleanup failed", {
        productId: id,
        storagePaths,
      });
    }
  }

  await audit(supabase, "product.deleted", "product", id, { slug: existing.slug });
  revalidatePath("/admin/products");
  revalidatePath("/fragrances");
  revalidatePath("/");
  revalidatePath(`/products/${existing.slug}`);
  redirect("/admin/products?saved=deleted");
}

// ─────────────────────────────────────────────────────────────
// Catalogue: create products, variants, images
// ─────────────────────────────────────────────────────────────
export async function createProductAction(formData: FormData) {
  const { supabase } = await requireStaffClient();

  const fragranceId = str(formData, "fragranceId");
  const categoryId = str(formData, "categoryId") || null;
  const slug = normaliseSlug(str(formData, "slug"));
  if (!fragranceId || !isUuid(fragranceId)) redirect("/admin/products/new?error=missing_fragrance");
  if (!isValidSlug(slug)) redirect("/admin/products/new?error=invalid_slug");

  const productTypeRaw = str(formData, "productType");
  const productType: ProductType | null = productTypeRaw
    ? oneOf(productTypeRaw, productTypes, "agarbatti")
    : null;

  const sku = str(formData, "sku").toUpperCase();
  const packLabel = str(formData, "packLabel") || "Pack";
  const mrp = rupeesToPaise(str(formData, "mrpRupees"));
  const price = rupeesToPaise(str(formData, "priceRupees"));

  if (!sku || mrp === null || price === null || price > mrp) {
    redirect("/admin/products/new?error=invalid_variant");
  }

  const { data: createdId, error } = await supabase.rpc("admin_create_product_with_variant", {
    p_fragrance_id: fragranceId,
    p_category_id: categoryId,
    p_slug: slug,
    p_short_description: str(formData, "shortDescription") || null,
    p_product_type: productType,
    p_sku: sku,
    p_pack_label: packLabel,
    p_mrp_paise: mrp,
    p_price_paise: price,
    p_tax_rate_bps: Math.min(5000, Math.max(0, int(formData, "taxRateBps", 1200))),
  });

  if (error || !createdId) {
    const msg = error?.message || "";
    if (error?.code === "23505" && msg.includes("sku")) {
      redirect("/admin/products/new?error=sku_taken");
    }
    if (error?.code === "23505") {
      redirect("/admin/products/new?error=slug_taken");
    }
    redirect("/admin/products/new?error=create_failed");
  }

  revalidatePath("/admin/products");
  revalidatePath("/fragrances");
  redirect(`/admin/products/${createdId}?saved=created`);
}

export async function createVariantAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const sku = str(formData, "sku").toUpperCase();
  const packLabel = str(formData, "packLabel");
  if (!productId || !sku || !packLabel) {
    redirect(`/admin/products/${productId}?error=missing_variant_fields`);
  }

  const mrp = rupeesToPaise(str(formData, "mrpRupees"));
  const price = rupeesToPaise(str(formData, "priceRupees"));
  if (mrp === null || price === null) {
    redirect(`/admin/products/${productId}?error=invalid_price`);
  }
  if (price > mrp) {
    redirect(`/admin/products/${productId}?error=price_above_mrp`);
  }
  const active = bool(formData, "active");
  if (active && price <= 0) {
    redirect(`/admin/products/${productId}?error=invalid_price`);
  }

  const { data: last } = await supabase
    .from("product_variants")
    .select("position")
    .eq("product_id", productId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase.from("product_variants").insert({
    product_id: productId,
    sku,
    pack_label: packLabel,
    net_quantity: str(formData, "netQuantity") || null,
    weight_grams: int(formData, "weightGrams") || null,
    mrp_paise: mrp,
    price_paise: price,
    tax_rate_bps: Math.min(5000, Math.max(0, int(formData, "taxRateBps", 1200))),
    low_stock_threshold: Math.max(0, int(formData, "lowStockThreshold", 5)),
    stock_available: 0,
    stock_reserved: 0,
    active,
    position: (last?.position ?? -1) + 1,
  });

  if (error) {
    const reason = error.code === "23505" ? "sku_taken" : "variant_create_failed";
    redirect(`/admin/products/${productId}?error=${reason}`);
  }

  await audit(supabase, "variant.created", "product", productId, { sku });
  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/fragrances");
  redirect(`/admin/products/${productId}?saved=variant_created`);
}

export async function uploadProductImageAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const file = formData.get("image");
  if (!productId || !isUuid(productId)) redirect("/admin/products?error=missing_product");
  if (!(file instanceof File) || file.size === 0) {
    redirect(`/admin/products/${productId}?error=image_missing`);
  }
  const extension = imageTypes[file.type];
  if (!extension) redirect(`/admin/products/${productId}?error=image_type`);
  if (file.size > maxImageBytes) {
    redirect(`/admin/products/${productId}?error=image_too_large`);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (sniffImageType(bytes) !== extension) {
    redirect(`/admin/products/${productId}?error=image_type`);
  }

  const { data: product } = await supabase
    .from("products")
    .select("slug")
    .eq("id", productId)
    .maybeSingle();

  const { data: last } = await supabase
    .from("product_images")
    .select("position")
    .eq("product_id", productId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const path = `products/${productId}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage
    .from(env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET)
    .upload(path, file, {
      contentType: file.type,
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadError) redirect(`/admin/products/${productId}?error=image_upload_failed`);

  const { data: publicUrl } = supabase.storage
    .from(env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET)
    .getPublicUrl(path);

  const { error: insertError } = await supabase.from("product_images").insert({
    product_id: productId,
    url: publicUrl.publicUrl,
    storage_path: path,
    alt_text: str(formData, "altText") || null,
    position: (last?.position ?? -1) + 1,
  });

  if (insertError) {
    await supabase.storage.from(env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET).remove([path]);
    redirect(`/admin/products/${productId}?error=image_save_failed`);
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/fragrances");
  if (product?.slug) revalidatePath(`/products/${product.slug}`);
  redirect(`/admin/products/${productId}?saved=image`);
}

export async function deleteProductImageAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const imageId = str(formData, "imageId");
  if (!productId || !imageId || !isUuid(productId) || !isUuid(imageId)) {
    redirect("/admin/products?error=missing_image");
  }

  // Delete the database record first so a DB failure never leaves a broken image URL.
  const { data: deleted, error } = await supabase
    .from("product_images")
    .delete()
    .eq("id", imageId)
    .eq("product_id", productId)
    .select("id, storage_path")
    .maybeSingle();

  if (error) redirect(`/admin/products/${productId}?error=image_delete_failed`);
  if (!deleted) redirect(`/admin/products/${productId}?error=image_not_found`);

  if (deleted.storage_path) {
    const { error: storageError } = await supabase.storage
      .from(env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET)
      .remove([deleted.storage_path]);
    if (storageError) {
      console.error("[admin/deleteProductImage] Storage object cleanup failed", {
        productId,
        imageId,
        storagePath: deleted.storage_path,
      });
    }
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/fragrances");
  redirect(`/admin/products/${productId}?saved=image_deleted`);
}

export async function moveProductImageAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const productId = str(formData, "productId");
  const imageId = str(formData, "imageId");
  const direction = str(formData, "direction") === "up" ? -1 : 1;
  if (!productId || !imageId || !isUuid(productId) || !isUuid(imageId)) {
    redirect("/admin/products?error=missing_image");
  }

  const { error } = await supabase.rpc("admin_swap_product_image_positions", {
    p_product_id: productId,
    p_image_id: imageId,
    p_direction: direction,
  });

  if (error) {
    redirect(`/admin/products/${productId}?error=image_order_failed`);
  }

  revalidatePath(`/admin/products/${productId}`);
  revalidatePath("/fragrances");
  redirect(`/admin/products/${productId}?saved=image_order`);
}

// ─────────────────────────────────────────────────────────────
// Categories
// ─────────────────────────────────────────────────────────────
export async function createCategoryAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const name = str(formData, "name");
  const slug = normaliseSlug(str(formData, "slug") || name);
  if (!name || !isValidSlug(slug)) redirect("/admin/categories?error=invalid_category");

  const { error } = await supabase.from("categories").insert({
    name,
    slug,
    description: str(formData, "description") || null,
    active: bool(formData, "active"),
    sort_order: int(formData, "sortOrder", 0),
  });
  if (error) {
    const reason = error.code === "23505" ? "slug_taken" : "create_failed";
    redirect(`/admin/categories?error=${reason}`);
  }
  revalidatePath("/admin/categories");
  revalidatePath("/fragrances");
  redirect("/admin/categories?saved=created");
}

export async function updateCategoryAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const id = str(formData, "id");
  const name = str(formData, "name");
  const slug = normaliseSlug(str(formData, "slug") || name);
  if (!id || !name || !isValidSlug(slug)) {
    redirect("/admin/categories?error=invalid_category");
  }

  const { error } = await supabase
    .from("categories")
    .update({
      name,
      slug,
      description: str(formData, "description") || null,
      active: bool(formData, "active"),
      sort_order: int(formData, "sortOrder", 0),
    })
    .eq("id", id);
  if (error) {
    const reason = error.code === "23505" ? "slug_taken" : "update_failed";
    redirect(`/admin/categories?error=${reason}`);
  }
  revalidatePath("/admin/categories");
  revalidatePath("/fragrances");
  redirect("/admin/categories?saved=updated");
}

export async function deleteCategoryAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const id = str(formData, "id");
  if (!id) redirect("/admin/categories?error=missing_category");
  const { error } = await supabase.from("categories").delete().eq("id", id);
  if (error) redirect("/admin/categories?error=delete_failed");
  revalidatePath("/admin/categories");
  revalidatePath("/fragrances");
  redirect("/admin/categories?saved=deleted");
}

// ─────────────────────────────────────────────────────────────
// Coupons
// ─────────────────────────────────────────────────────────────
export async function saveCouponAction(formData: FormData) {
  const { supabase, context } = await requireAdminClient();
  const id = str(formData, "id");
  const code = normaliseCouponCode(str(formData, "code"));
  const type = oneOf(str(formData, "discountType"), ["percentage", "fixed"] as const, "percentage");
  if (!isValidCouponCode(code)) redirect("/admin/coupons?error=invalid_code");

  const discountValue = couponDiscountValue({ type, raw: str(formData, "discountValue") });
  if (discountValue === null) redirect("/admin/coupons?error=invalid_discount");

  const minimumOrder = rupeesToPaise(str(formData, "minimumOrderRupees"));
  if (minimumOrder === null) redirect("/admin/coupons?error=invalid_minimum");

  const maxDiscountRaw = str(formData, "maxDiscountRupees");
  const maxDiscount = maxDiscountRaw === "" ? null : rupeesToPaise(maxDiscountRaw);
  if (maxDiscountRaw !== "" && (maxDiscount === null || maxDiscount <= 0)) {
    redirect("/admin/coupons?error=invalid_max_discount");
  }

  const startsRaw = str(formData, "startsAt");
  const startsAt = startsRaw ? parseIstDateTime(startsRaw) : new Date();
  if (!startsAt) redirect("/admin/coupons?error=invalid_dates");

  const expiresRaw = str(formData, "expiresAt");
  const expiresAt = expiresRaw ? parseIstDateTime(expiresRaw) : null;
  if (expiresRaw && !expiresAt) redirect("/admin/coupons?error=invalid_dates");
  if (expiresAt && expiresAt <= startsAt) {
    redirect("/admin/coupons?error=invalid_dates");
  }

  const usageLimitRaw = str(formData, "usageLimit");
  const usageLimit = usageLimitRaw === "" ? null : Math.max(0, int(formData, "usageLimit"));
  if (usageLimit !== null && usageLimit <= 0) {
    redirect("/admin/coupons?error=invalid_usage_limit");
  }
  const perCustomer = Math.max(1, int(formData, "perCustomerLimit", 1));

  const requestedProductIds = parseUuidArray(
    formData.getAll("appliesToProductIds").map((value) => String(value)),
  );
  const requestedCategoryIds = parseUuidArray(
    formData.getAll("appliesToCategoryIds").map((value) => String(value)),
  );

  let validProductIds: string[] = [];
  if (requestedProductIds.length > 0) {
    const { data: foundProducts } = await supabase
      .from("products")
      .select("id")
      .in("id", requestedProductIds);
    validProductIds = (foundProducts ?? []).map((row) => row.id);
  }

  let validCategoryIds: string[] = [];
  if (requestedCategoryIds.length > 0) {
    const { data: foundCategories } = await supabase
      .from("categories")
      .select("id")
      .in("id", requestedCategoryIds);
    validCategoryIds = (foundCategories ?? []).map((row) => row.id);
  }

  const payload = {
    code,
    description: str(formData, "description") || null,
    discount_type: type,
    discount_value: discountValue,
    minimum_order_paise: minimumOrder,
    max_discount_paise: maxDiscount,
    starts_at: startsAt.toISOString(),
    expires_at: expiresAt ? expiresAt.toISOString() : null,
    usage_limit: usageLimit,
    per_customer_limit: perCustomer,
    applies_to_product_ids: validProductIds,
    applies_to_category_ids: validCategoryIds,
    active: bool(formData, "active"),
  };

  const { error } = id
    ? await supabase.from("coupons").update(payload).eq("id", id)
    : await supabase.from("coupons").insert({ ...payload, created_by: context.user.id });

  if (error) {
    const reason = error.code === "23505" ? "code_taken" : "save_failed";
    redirect(`/admin/coupons?error=${reason}`);
  }

  await audit(supabase, id ? "coupon.updated" : "coupon.created", "coupon", id || code, {
    code,
    discount_type: type,
    discount_value: discountValue,
    active: payload.active,
  });
  revalidatePath("/admin/coupons");
  redirect(`/admin/coupons?saved=${id ? "updated" : "created"}`);
}

export async function toggleCouponAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const id = str(formData, "id");
  if (!id) redirect("/admin/coupons?error=missing_coupon");
  const nextActive = bool(formData, "active");
  const { error } = await supabase
    .from("coupons")
    .update({ active: nextActive })
    .eq("id", id);
  if (error) redirect("/admin/coupons?error=update_failed");
  await audit(supabase, nextActive ? "coupon.activated" : "coupon.deactivated", "coupon", id, {
    active: nextActive,
  });
  revalidatePath("/admin/coupons");
  redirect("/admin/coupons?saved=updated");
}

export async function deleteCouponAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const id = str(formData, "id");
  if (!id) redirect("/admin/coupons?error=missing_coupon");
  const { error } = await supabase.from("coupons").delete().eq("id", id);
  if (error) redirect("/admin/coupons?error=in_use");
  revalidatePath("/admin/coupons");
  redirect("/admin/coupons?saved=deleted");
}

// ─────────────────────────────────────────────────────────────
// Orders: cancellation + refunds
// ─────────────────────────────────────────────────────────────
export async function cancelOrderAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  const reason = str(formData, "reason") || null;
  if (!orderId) redirect("/admin/orders?error=missing_order");

  const { error } = await supabase.rpc("admin_cancel_order", {
    p_order_id: orderId,
    p_reason: reason,
  });
  if (error) {
    const reasonCode = error.message.includes("ORDER_ALREADY_PAID")
      ? "paid_order_not_cancellable"
      : "order_cancel_failed";
    redirect(`/admin/orders/${orderNumber}?error=${reasonCode}`);
  }

  await sendOrderEventEmail({
    admin: createAdminClient(),
    orderId,
    eventKey: `cancellation:${orderId}`,
    template: "cancellation",
    extra: { cancellationReason: reason },
  }).catch((emailError) => {
    console.error("[admin/cancel] Cancellation email failed", {
      message: emailError instanceof Error ? emailError.message : "unknown",
    });
  });

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath("/account/orders");
  redirect(`/admin/orders/${orderNumber}?saved=cancelled`);
}

export async function resolveCancellationRequestAction(formData: FormData) {
  const { supabase } = await requireStaffClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  const decision = str(formData, "decision");
  const note = str(formData, "note") || null;
  if (!orderId || (decision !== "approved" && decision !== "rejected")) {
    redirect(`/admin/orders/${orderNumber || ""}?error=order_update_failed`);
  }

  const { error } = await supabase.rpc("admin_resolve_cancellation_request", {
    p_order_id: orderId,
    p_decision: decision,
    p_note: note,
  });
  if (error) {
    const reason = error.message.includes("REFUND_REQUIRED_BEFORE_CANCEL")
      ? "paid_order_not_cancellable"
      : "order_cancel_failed";
    redirect(`/admin/orders/${orderNumber}?error=${reason}`);
  }

  if (decision === "approved") {
    await sendOrderEventEmail({
      admin: createAdminClient(),
      orderId,
      eventKey: `cancellation:${orderId}`,
      template: "cancellation",
      extra: { cancellationReason: note },
    }).catch((emailError) => {
      console.error("[admin/resolve_cancellation] Cancellation email failed", {
        message: emailError instanceof Error ? emailError.message : "unknown",
      });
    });
  }

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath("/account/orders");
  redirect(
    `/admin/orders/${orderNumber}?saved=${decision === "approved" ? "cancelled" : "cancellation_rejected"}`,
  );
}

export async function refundOrderAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const orderId = str(formData, "orderId");
  const orderNumber = str(formData, "orderNumber");
  const paymentId = str(formData, "paymentId");
  const idempotencyKey = str(formData, "idempotencyKey") || undefined;
  if (!orderId || !paymentId) redirect("/admin/orders?error=missing_payment");
  if (!razorpayConfigured) {
    redirect(`/admin/orders/${orderNumber}?error=razorpay_not_configured`);
  }

  const amount = rupeesToPaise(str(formData, "amountRupees"));
  if (amount === null || amount <= 0) {
    redirect(`/admin/orders/${orderNumber}?error=invalid_refund_amount`);
  }
  const reason = str(formData, "reason");
  if (!reason) redirect(`/admin/orders/${orderNumber}?error=refund_reason_required`);

  const result = await executeAdminRefund({
    supabase,
    orderId,
    paymentId,
    amountPaise: amount,
    reason,
    idempotencyKey,
  });

  if (!result.ok) {
    const code = result.errorCode ?? "refund_failed";
    if (result.operationState === "outcome_unknown") {
      redirect(
        `/admin/orders/${orderNumber}?error=refund_outcome_unknown${result.providerRefundId ? `&refund=${encodeURIComponent(result.providerRefundId)}` : ""}`,
      );
    }
    if (result.operationState === "reconciliation_required") {
      redirect(
        `/admin/orders/${orderNumber}?error=refund_reconciliation_required${result.providerRefundId ? `&refund=${encodeURIComponent(result.providerRefundId)}` : ""}`,
      );
    }
    if (code.includes("REFUND_IN_PROGRESS")) {
      redirect(`/admin/orders/${orderNumber}?error=refund_in_progress`);
    }
    if (code.includes("REFUND_EXCEEDS_PAYMENT")) {
      redirect(`/admin/orders/${orderNumber}?error=refund_exceeds_payment`);
    }
    if (code.includes("ORDER_RECONCILIATION_REQUIRED")) {
      redirect(`/admin/orders/${orderNumber}?error=reconciliation_pending`);
    }
    if (code.includes("PAYMENT_NOT_REFUNDABLE") || code.includes("PAYMENT_NOT_CAPTURED")) {
      redirect(`/admin/orders/${orderNumber}?error=payment_not_refundable`);
    }
    redirect(`/admin/orders/${orderNumber}?error=refund_provider_failed`);
  }

  const refundStatus = result.operationState === "processed" ? "processed" : "processing";
  const refundTemplate = refundStatus === "processed" ? "refund_completed" : "refund_initiated";
  const refundRef = result.providerRefundId || result.refundId || orderId;

  await sendOrderEventEmail({
    admin: createAdminClient(),
    orderId,
    eventKey: `${refundTemplate}:${refundRef}`,
    template: refundTemplate,
    extra: {
      refundAmountPaise: amount,
      refundReference: refundRef,
    },
  }).catch((emailError) => {
    console.error("[admin/refund] Refund email failed", {
      message: emailError instanceof Error ? emailError.message : "unknown",
    });
  });

  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${orderNumber}`);
  revalidatePath("/account/orders");
  redirect(
    `/admin/orders/${orderNumber}?saved=${refundStatus === "processed" ? "refund" : "refund_processing"}`,
  );
}

export async function processDeletionRequestAction(formData: FormData) {
  const { supabase } = await requireAdminClient();
  const requestId = str(formData, "requestId");
  const status = oneOf(str(formData, "status"), ["in_review", "completed", "rejected"] as const, "in_review");
  const adminNotes = str(formData, "adminNotes") || null;
  const anonymize = bool(formData, "anonymize");

  if (!requestId) redirect("/admin/customers?error=missing_request");

  const { error } = await supabase.rpc("admin_process_deletion_request", {
    p_request_id: requestId,
    p_status: status,
    p_admin_notes: adminNotes,
    p_anonymize: anonymize,
  });

  if (error) redirect("/admin/customers?error=deletion_update_failed");
  revalidatePath("/admin/customers");
  redirect("/admin/customers?saved=deletion_updated");
}

// ─────────────────────────────────────────────────────────────
// Customer roles
// ─────────────────────────────────────────────────────────────
export async function updateCustomerRoleAction(formData: FormData) {
  const { supabase, context } = await requireAdminClient();
  const userId = str(formData, "userId");
  const roleRaw = str(formData, "role");
  const modeRaw = str(formData, "mode");
  if (!userId || !isUuid(userId)) redirect("/admin/customers?error=missing_customer");
  if (roleRaw !== "staff" && roleRaw !== "admin") {
    redirect("/admin/customers?error=invalid_role");
  }
  if (modeRaw !== "grant" && modeRaw !== "revoke") {
    redirect("/admin/customers?error=invalid_role");
  }
  const role = roleRaw as "staff" | "admin";
  const mode = modeRaw as "grant" | "revoke";
  if (userId === context.user.id) redirect("/admin/customers?error=self_role");

  if (mode === "revoke" && role === "admin") {
    const { count } = await supabase
      .from("user_roles")
      .select("user_id", { count: "exact", head: true })
      .eq("role", "admin");
    if ((count ?? 0) <= 1) redirect("/admin/customers?error=last_admin");
  }

  const { error } =
    mode === "revoke"
      ? await supabase.from("user_roles").delete().eq("user_id", userId).eq("role", role)
      : await supabase
          .from("user_roles")
          .upsert(
            { user_id: userId, role, granted_by: context.user.id },
            { onConflict: "user_id,role" },
          );

  if (error) redirect("/admin/customers?error=role_update_failed");

  await audit(supabase, `role.${mode}`, "user", userId, { role });
  revalidatePath("/admin/customers");
  redirect(`/admin/customers?saved=${mode === "grant" ? "role_granted" : "role_revoked"}`);
}

export async function retryNotificationAction(formData: FormData) {
  await requireStaffClient();
  const notificationId = str(formData, "notificationId");
  const rawReturnTo = str(formData, "returnTo");
  const returnTo =
    rawReturnTo.startsWith("/admin") && !rawReturnTo.startsWith("//")
      ? rawReturnTo
      : "/admin/payments";
  if (!notificationId || !isUuid(notificationId)) {
    redirect(`${returnTo}?error=invalid_notification`);
  }

  const admin = createAdminClient();
  const { data: row } = await admin
    .from("notification_logs")
    .select("id, event_key, template, order_id, metadata")
    .eq("id", notificationId)
    .maybeSingle();

  if (!row || !row.order_id) {
    redirect(`${returnTo}?error=notification_retry_unavailable`);
  }

  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  const result = await sendOrderEventEmail({
    admin,
    orderId: row.order_id,
    eventKey: row.event_key,
    template: row.template as NotificationTemplate,
    extra: {
      refundAmountPaise:
        typeof meta.refundAmountPaise === "number" ? meta.refundAmountPaise : null,
      refundReference: typeof meta.refundReference === "string" ? meta.refundReference : null,
      forceRetry: true,
    },
  });

  revalidatePath("/admin/payments");
  if (!result.sent) {
    redirect(`${returnTo}?error=${result.reason || "notification_retry_failed"}`);
  }
  redirect(`${returnTo}?saved=notification_retried`);
}
