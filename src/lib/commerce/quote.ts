import "server-only";
import { createAdminClient } from "@/lib/supabase/public";
import type { CartQuote, PricedCartLine, ProductType } from "@/lib/types";
import type { CartInput } from "@/lib/validation/checkout";

export class CommerceError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status = 409) {
    super(message);
    this.name = "CommerceError";
    this.code = code;
    this.status = status;
  }
}

const errorMessages: Record<string, string> = {
  EMPTY_CART: "Your cart is empty.",
  INVALID_QUANTITY: "One of the quantities in your cart is invalid.",
  VARIANT_NOT_FOUND: "One of the products in your cart is no longer available.",
  VARIANT_UNAVAILABLE: "One of the products in your cart is no longer available.",
  VARIANT_NOT_PRICED: "One of the products in your cart is not available for purchase yet.",
  VARIANT_TYPE_MISSING: "One of the products is missing required information.",
  INSUFFICIENT_STOCK: "There is not enough stock for one of the products in your cart.",
  COUPON_INVALID: "That coupon code is not valid.",
  COUPON_NOT_STARTED: "That coupon is not active yet.",
  COUPON_EXPIRED: "That coupon has expired.",
  COUPON_EXHAUSTED: "That coupon has reached its usage limit.",
  COUPON_MINIMUM_NOT_MET: "Your eligible items do not meet the minimum value for that coupon.",
  COUPON_NOT_APPLICABLE: "That coupon does not apply to any items in your cart.",
  COUPON_PER_CUSTOMER_LIMIT: "That coupon has already been used with this email address.",
  AMOUNT_OVERFLOW: "The order amount exceeds the supported limit.",
  INVALID_ADDRESS: "Please check the delivery address and PIN code.",
  INVALID_BILLING_ADDRESS: "Please check the billing address and PIN code.",
  SHIPPING_NOT_SERVICEABLE: "Delivery is not available for the selected PIN code or state.",
  SHIPPING_MIN_ORDER_NOT_MET: "Your order does not meet the minimum order value for this delivery zone.",
  QUOTE_CHANGED: "Your order total changed before checkout. Please review the updated summary and confirm.",
  TOO_MANY_LINES: "Your cart contains too many different products.",
  INVALID_CUSTOMER: "Please check the customer details and try again.",
  INVALID_IDEMPOTENCY_KEY: "Your checkout session expired. Please refresh and try again.",
  PAYMENT_NOT_FOUND: "The payment reference could not be found.",
  IDEMPOTENCY_CONFLICT: "Your cart or delivery details changed. Please start a fresh checkout attempt.",
  IDEMPOTENCY_ACTOR_MISMATCH: "This checkout session does not match your account or browser session.",
  GUEST_SESSION_REQUIRED: "A secure guest session is required to complete checkout.",
  PAYMENT_INITIATION_IN_PROGRESS: "Payment initiation is already in progress. Please wait a moment.",
  ORDER_RECONCILIATION_REQUIRED: "This order is currently under payment review. Please do not pay again.",
  PAYMENT_AMOUNT_MISMATCH: "The paid amount does not match the order total.",
  ORDER_NOT_FOUND: "Order not found.",
  ORDER_ACCESS_DENIED: "You do not have access to this order.",
  ORDER_NOT_PAYABLE: "This order can no longer be paid.",
  ORDER_EXPIRED: "The payment window for this order has expired. Please start a new order.",
};

export function commerceErrorMessage(code: string) {
  return errorMessages[code] || "Something went wrong. Please try again.";
}

type RpcQuoteLine = {
  variant_id: string;
  product_id: string;
  product_slug: string;
  product_name: string;
  hindi_name: string;
  variant_label: string;
  sku: string;
  image_url: string;
  quantity: number;
  unit_price_paise: number;
  mrp_paise: number;
  tax_rate_bps: number;
  discount_paise: number;
  line_subtotal_paise: number;
  tax_paise: number;
  available_stock: number;
  product_type: ProductType;
};

type RpcQuoteResult = {
  lines: RpcQuoteLine[];
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  shipping_paise: number;
  base_shipping_paise?: number;
  total_paise: number;
  coupon_code: string | null;
  coupon_id: string | null;
  free_shipping_threshold_paise: number;
  free_shipping_remaining_paise?: number;
  total_weight_grams?: number;
  shipping_serviceable?: boolean | null;
  shipping_zone_name?: string | null;
  shipping_estimated_days?: string | null;
  shipping_charge_type?: "flat" | "weight_based";
  shipping_message?: string | null;
  shipping_min_order_paise?: number;
  shipping_min_order_met?: boolean;
  cod_enabled: boolean;
};

function aggregateItems(items: CartInput["items"]) {
  const map = new Map<string, number>();
  for (const item of items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw new CommerceError("INVALID_QUANTITY", errorMessages.INVALID_QUANTITY);
    }
    const next = (map.get(item.variantId) || 0) + item.quantity;
    if (!Number.isSafeInteger(next) || next > 99) {
      throw new CommerceError("INVALID_QUANTITY", errorMessages.INVALID_QUANTITY);
    }
    map.set(item.variantId, next);
  }
  if (map.size > 20) {
    throw new CommerceError("TOO_MANY_LINES", errorMessages.TOO_MANY_LINES);
  }
  return [...map.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export async function quoteCart(input: CartInput): Promise<CartQuote> {
  const items = aggregateItems(input.items);
  if (items.length === 0) throw new CommerceError("EMPTY_CART", errorMessages.EMPTY_CART);

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("quote_cart", {
    p_items: items,
    p_coupon_code: input.couponCode?.trim() || null,
    p_customer_email: input.customerEmail?.trim().toLowerCase() || null,
    p_postal_code: input.postalCode?.trim() || null,
    p_state: input.state?.trim() || null,
  });

  if (error) {
    const code = error.message.split(":")[0]?.trim() || "QUOTE_FAILED";
    if (errorMessages[code]) {
      const status = code.startsWith("COUPON_") ? 422 : 409;
      throw new CommerceError(code, commerceErrorMessage(code), status);
    }
    console.error("[commerce] Quote RPC failed", { code: error.code });
    throw new CommerceError("QUOTE_FAILED", "We could not price your cart. Please try again.", 500);
  }

  const rpc = data as unknown as RpcQuoteResult | null;
  if (!rpc || !Array.isArray(rpc.lines)) {
    throw new CommerceError("QUOTE_FAILED", "We could not price your cart. Please try again.", 500);
  }

  const lines: PricedCartLine[] = rpc.lines.map((line) => ({
    variantId: line.variant_id,
    productId: line.product_id,
    productSlug: line.product_slug,
    productName: line.product_name || "Vasudhaiva fragrance",
    hindiName: line.hindi_name || "",
    variantLabel: line.variant_label,
    sku: line.sku,
    image: line.image_url || "/assets/brand/vasudhaiva-logo.png",
    quantity: line.quantity,
    unitPricePaise: line.unit_price_paise,
    mrpPaise: line.mrp_paise,
    taxRateBps: line.tax_rate_bps,
    discountPaise: line.discount_paise,
    lineSubtotalPaise: line.line_subtotal_paise,
    lineTaxPaise: line.tax_paise,
    availableStock: line.available_stock,
    productType: line.product_type,
  }));

  return {
    lines,
    subtotalPaise: rpc.subtotal_paise,
    discountPaise: rpc.discount_paise,
    taxPaise: rpc.tax_paise,
    shippingPaise: rpc.shipping_paise,
    baseShippingPaise: rpc.base_shipping_paise ?? rpc.shipping_paise,
    totalPaise: rpc.total_paise,
    couponCode: rpc.coupon_code ?? null,
    couponId: rpc.coupon_id ?? null,
    freeShippingThresholdPaise: rpc.free_shipping_threshold_paise ?? 0,
    freeShippingRemainingPaise: rpc.free_shipping_remaining_paise ?? 0,
    totalWeightGrams: rpc.total_weight_grams ?? 0,
    shippingServiceable: rpc.shipping_serviceable ?? null,
    shippingZoneName: rpc.shipping_zone_name ?? null,
    shippingEstimatedDays: rpc.shipping_estimated_days ?? null,
    shippingChargeType: rpc.shipping_charge_type ?? "flat",
    shippingMessage: rpc.shipping_message ?? null,
    shippingMinOrderPaise: rpc.shipping_min_order_paise ?? 0,
    shippingMinOrderMet: rpc.shipping_min_order_met ?? true,
    codAvailable: Boolean(rpc.cod_enabled),
    warnings: [],
  };
}
