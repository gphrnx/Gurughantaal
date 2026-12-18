import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/public";
import type { FulfilmentStatus, PaymentStatus } from "@/lib/types";

export type OrderBillingAddress = {
  fullName: string;
  phone: string;
  email: string;
  line1: string;
  line2?: string | null;
  landmark?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type OrderRecord = {
  id: string;
  order_number: string;
  user_id: string | null;
  customer_name: string;
  email: string;
  phone: string;
  payment_status: PaymentStatus;
  payment_method?: string;
  fulfilment_status: FulfilmentStatus;
  reconciliation_required?: boolean;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  shipping_paise: number;
  total_paise: number;
  coupon_code: string | null;
  customer_note: string | null;
  billing_address: OrderBillingAddress | null;
  placed_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  cancellation_requested_at: string | null;
  cancellation_reason: string | null;
  cancellation_request_status: "requested" | "approved" | "rejected" | null;
  cancellation_reviewed_at: string | null;
  reservation_expires_at: string | null;
  order_items: Array<{
    id: string;
    product_name: string;
    hindi_name: string;
    sku: string;
    variant_label: string;
    product_type: string;
    image_url: string | null;
    quantity: number;
    unit_price_paise: number;
    mrp_paise: number;
    tax_paise: number;
    line_total_paise: number;
    product_slug?: string | null;
  }>;
  order_addresses:
    | {
        full_name: string;
        phone: string;
        email: string;
        line1: string;
        line2: string | null;
        landmark: string | null;
        city: string;
        state: string;
        postal_code: string;
        country: string;
      }
    | Array<{
        full_name: string;
        phone: string;
        email: string;
        line1: string;
        line2: string | null;
        landmark: string | null;
        city: string;
        state: string;
        postal_code: string;
        country: string;
      }>
    | null;
  payments: Array<{
    id: string;
    status: PaymentStatus;
    provider_order_id: string | null;
    provider_payment_id: string | null;
    amount_paise: number;
    method: string | null;
    captured_at: string | null;
    error_description: string | null;
    created_at: string;
  }>;
  refunds?: Array<{
    id: string;
    amount_paise: number;
    status: string;
    reason: string;
    provider_refund_id: string | null;
    processed_at: string | null;
    created_at: string;
  }>;
  shipments: Array<{
    id: string;
    courier_name: string | null;
    tracking_number: string | null;
    tracking_url: string | null;
    status: string;
    estimated_delivery_from: string | null;
    estimated_delivery_to: string | null;
    shipped_at: string | null;
    delivered_at: string | null;
  }>;
  order_status_history: Array<{
    id: string;
    to_payment_status: string | null;
    to_fulfilment_status: string | null;
    note: string | null;
    created_at: string;
  }>;
  invoices:
    | {
        invoice_number: string;
        issued_at: string;
      }
    | Array<{
        invoice_number: string;
        issued_at: string;
      }>
    | null;
};

const ORDER_SELECT = `id, order_number, user_id, customer_name, email, phone, payment_status, payment_method,
  fulfilment_status, reconciliation_required, subtotal_paise, discount_paise, tax_paise, shipping_paise, total_paise,
  coupon_code, customer_note, billing_address, placed_at, paid_at, cancelled_at,
  cancellation_requested_at, cancellation_reason, cancellation_request_status, cancellation_reviewed_at,
  reservation_expires_at,
  order_items(id, product_name, hindi_name, sku, variant_label, product_type, image_url,
    quantity, unit_price_paise, mrp_paise, tax_paise, line_total_paise),
  order_addresses(full_name, phone, email, line1, line2, landmark, city, state, postal_code, country),
  payments(id, status, provider_order_id, provider_payment_id, amount_paise, method, captured_at, error_description, created_at),
  refunds(id, amount_paise, status, reason, provider_refund_id, processed_at, created_at),
  shipments(id, courier_name, tracking_number, tracking_url, status, estimated_delivery_from,
    estimated_delivery_to, shipped_at, delivered_at),
  order_status_history(id, to_payment_status, to_fulfilment_status, note, created_at),
  invoices(invoice_number, issued_at)`;

export function createGuestAccessToken() {
  return randomBytes(32).toString("base64url");
}

export function hashGuestAccessToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function tokensMatch(hash: string | null, token: string) {
  if (!hash) return false;
  const left = Buffer.from(hash);
  const right = Buffer.from(hashGuestAccessToken(token));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export async function getOrderByNumber(orderNumber: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("orders")
    .select(ORDER_SELECT)
    .eq("order_number", orderNumber)
    .maybeSingle();
  if (error) throw new Error(`Unable to load order: ${error.message}`);
  return (data as unknown as OrderRecord) ?? null;
}

export async function getOrderForAccess({
  orderNumber,
  token,
  userId,
}: {
  orderNumber: string;
  token?: string | null;
  userId?: string | null;
}) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("orders")
    .select(`${ORDER_SELECT}, guest_access_token_hash`)
    .eq("order_number", orderNumber)
    .maybeSingle();

  if (error) throw new Error(`Unable to load order: ${error.message}`);
  if (!data) return { order: null, denied: true as const };

  const order = data as unknown as OrderRecord & { guest_access_token_hash: string | null };
  const ownsOrder = Boolean(userId && order.user_id === userId);
  const hasGuestAccess = Boolean(token && tokensMatch(order.guest_access_token_hash, token));

  if (!ownsOrder && !hasGuestAccess) {
    return { order: null, denied: true as const };
  }

  const { guest_access_token_hash: _ignored, ...safeOrder } = order;
  void _ignored;
  return { order: safeOrder as OrderRecord, denied: false as const };
}

export async function getOrdersForUser(userId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("orders")
    .select(
      `id, order_number, placed_at, payment_status, fulfilment_status, total_paise,
       cancellation_request_status,
       order_items(quantity),
       invoices(invoice_number)`,
    )
    .eq("user_id", userId)
    .order("placed_at", { ascending: false })
    .limit(50);

  if (error) throw new Error(`Unable to load orders: ${error.message}`);
  return (data ?? []) as unknown as Array<{
    id: string;
    order_number: string;
    placed_at: string;
    payment_status: PaymentStatus;
    fulfilment_status: FulfilmentStatus;
    total_paise: number;
    cancellation_request_status: "requested" | "approved" | "rejected" | null;
    order_items: Array<{ quantity: number }>;
    invoices: { invoice_number: string } | Array<{ invoice_number: string }> | null;
  }>;
}
