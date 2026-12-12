import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dispatchIdempotentNotification,
  renderOrderEmailHtml,
  type DispatchNotificationResult,
  type NotificationTemplate,
  type OrderEmailAddress,
  type OrderEmailItem,
  type OrderEmailShipment,
} from "@/lib/notifications/email";
import { absoluteUrl, formatINR } from "@/lib/utils";

type OrderNotificationRow = {
  id: string;
  order_number: string;
  customer_name: string;
  email: string;
  subtotal_paise: number;
  discount_paise: number;
  shipping_paise: number;
  total_paise: number;
  order_items: Array<{
    product_name: string;
    variant_label: string;
    quantity: number;
    line_total_paise: number;
  }>;
  order_addresses:
    | {
        full_name: string;
        phone: string;
        line1: string;
        line2: string | null;
        city: string;
        state: string;
        postal_code: string;
      }
    | Array<{
        full_name: string;
        phone: string;
        line1: string;
        line2: string | null;
        city: string;
        state: string;
        postal_code: string;
      }>
    | null;
  shipments: Array<{
    courier_name: string | null;
    tracking_number: string | null;
    tracking_url: string | null;
    estimated_delivery_from: string | null;
    estimated_delivery_to: string | null;
  }>;
};

export type OrderEmailExtra = {
  accessToken?: string;
  failureReason?: string | null;
  cancellationReason?: string | null;
  refundAmountPaise?: number | null;
  refundReference?: string | null;
  forceRetry?: boolean;
};

export async function sendOrderEventEmail({
  admin,
  orderId,
  eventKey,
  template,
  extra = {},
}: {
  admin: SupabaseClient;
  orderId: string;
  eventKey: string;
  template: NotificationTemplate;
  extra?: OrderEmailExtra;
}): Promise<DispatchNotificationResult> {
  const { data, error } = await admin
    .from("orders")
    .select(
      `id, order_number, customer_name, email, subtotal_paise, discount_paise, shipping_paise, total_paise,
       order_items(product_name, variant_label, quantity, line_total_paise),
       order_addresses(full_name, phone, line1, line2, city, state, postal_code),
       shipments(courier_name, tracking_number, tracking_url, estimated_delivery_from, estimated_delivery_to)`,
    )
    .eq("id", orderId)
    .maybeSingle();

  if (error || !data || !data.email) {
    return { sent: false, reason: "order_not_found" };
  }

  const order = data as unknown as OrderNotificationRow;
  const rawAddress = Array.isArray(order.order_addresses)
    ? order.order_addresses[0]
    : order.order_addresses;
  const rawShipment = order.shipments?.[0] ?? null;

  const items: OrderEmailItem[] = (order.order_items ?? []).map((item) => ({
    productName: item.product_name,
    variantLabel: item.variant_label,
    quantity: item.quantity,
    lineTotalPaise: item.line_total_paise,
  }));

  const address: OrderEmailAddress | null = rawAddress
    ? {
        fullName: rawAddress.full_name,
        phone: rawAddress.phone,
        line1: rawAddress.line1,
        line2: rawAddress.line2,
        city: rawAddress.city,
        state: rawAddress.state,
        postalCode: rawAddress.postal_code,
      }
    : null;

  const shipment: OrderEmailShipment | null = rawShipment
    ? {
        courierName: rawShipment.courier_name,
        trackingNumber: rawShipment.tracking_number,
        trackingUrl: rawShipment.tracking_url,
        estimatedDeliveryFrom: rawShipment.estimated_delivery_from,
        estimatedDeliveryTo: rawShipment.estimated_delivery_to,
      }
    : null;

  const orderUrl = extra.accessToken
    ? absoluteUrl(`/orders/${order.order_number}?token=${encodeURIComponent(extra.accessToken)}`)
    : absoluteUrl("/track-order");

  let subject = `Order update — ${order.order_number}`;
  let heading = "Order update";
  let introParagraphs: string[] = [];
  let ctaLabel = "View your order";
  let ctaHref = orderUrl;
  let includeShipment = false;
  let includeRefund = false;

  switch (template) {
    case "order_confirmation":
      subject = `Order confirmed — ${order.order_number}`;
      heading = "Your order is confirmed.";
      introParagraphs = [
        `Thank you, ${order.customer_name}. We have confirmed order ${order.order_number} for ${formatINR(order.total_paise)}.`,
        "Our team is preparing your items and will send tracking details as soon as your parcel is dispatched.",
      ];
      break;
    case "payment_confirmation":
      subject = `Payment received — ${order.order_number}`;
      heading = "Payment received.";
      introParagraphs = [
        `Hello ${order.customer_name}, your payment of ${formatINR(order.total_paise)} for order ${order.order_number} has been verified.`,
        "You can download your payment receipt anytime from your order page.",
      ];
      break;
    case "payment_pending":
      subject = `Payment awaiting confirmation — ${order.order_number}`;
      heading = "Your payment is awaiting confirmation.";
      introParagraphs = [
        `Hello ${order.customer_name}, your payment for order ${order.order_number} (${formatINR(order.total_paise)}) has been authorized and is awaiting final confirmation from the bank.`,
        "Please do not pay again. We will notify you as soon as confirmation is complete.",
      ];
      break;
    case "payment_failure":
      subject = `Payment unsuccessful — ${order.order_number}`;
      heading = "Your payment did not complete.";
      introParagraphs = [
        `Hello ${order.customer_name}, the payment attempt for order ${order.order_number} (${formatINR(order.total_paise)}) could not be completed.`,
        extra.failureReason
          ? `Reason reported: ${extra.failureReason}.`
          : "No successful charge was captured. If an amount was debited by your bank, it is normally reversed automatically.",
        "If your order is still within its payment window, you can retry payment or place a fresh order.",
      ];
      ctaLabel = "Track or retry order";
      break;
    case "shipment_confirmation":
      subject = `Your order has shipped — ${order.order_number}`;
      heading = "Your order is on its way.";
      introParagraphs = [
        `Hello ${order.customer_name}, order ${order.order_number} has been dispatched.`,
        "Use the tracking details below to follow your delivery.",
      ];
      includeShipment = true;
      ctaLabel = shipment?.trackingUrl ? "Track shipment" : "View your order";
      ctaHref = shipment?.trackingUrl || orderUrl;
      break;
    case "delivery_confirmation":
      subject = `Order delivered — ${order.order_number}`;
      heading = "Your order has been delivered.";
      introParagraphs = [
        `Hello ${order.customer_name}, order ${order.order_number} has been marked as delivered.`,
        "Thank you for choosing Gurughantaal · Vasudhaiva. If you need any assistance, reply to this email.",
      ];
      includeShipment = true;
      break;
    case "cancellation":
      subject = `Order cancelled — ${order.order_number}`;
      heading = "Your order has been cancelled.";
      introParagraphs = [
        `Hello ${order.customer_name}, order ${order.order_number} has been cancelled.`,
        extra.cancellationReason ? `Note: ${extra.cancellationReason}` : "If you have any questions, our team is happy to help.",
      ];
      ctaLabel = "Contact support";
      ctaHref = absoluteUrl("/contact");
      break;
    case "refund_initiated":
      subject = `Refund initiated — ${order.order_number}`;
      heading = "Your refund has been initiated.";
      introParagraphs = [
        `Hello ${order.customer_name}, we have initiated a refund for order ${order.order_number}.`,
        "The amount will return to your original payment method once your bank or card issuer completes processing.",
      ];
      includeRefund = true;
      ctaLabel = "Contact support";
      ctaHref = absoluteUrl("/contact");
      break;
    case "refund_completed":
      subject = `Refund completed — ${order.order_number}`;
      heading = "Your refund is complete.";
      introParagraphs = [
        `Hello ${order.customer_name}, your refund for order ${order.order_number} has been processed.`,
        "Depending on your bank or card issuer, it may take a few business days to reflect on your statement.",
      ];
      includeRefund = true;
      ctaLabel = "View your order";
      break;
    default:
      introParagraphs = [`Update for order ${order.order_number}.`];
  }

  const html = renderOrderEmailHtml({
    heading,
    introParagraphs,
    orderNumber: order.order_number,
    items,
    subtotalPaise: order.subtotal_paise,
    discountPaise: order.discount_paise,
    shippingPaise: order.shipping_paise,
    totalPaise: order.total_paise,
    address,
    shipment: includeShipment ? shipment : null,
    refundAmountPaise: includeRefund ? extra.refundAmountPaise : null,
    refundReference: includeRefund ? extra.refundReference : null,
    ctaLabel,
    ctaHref,
  });

  return dispatchIdempotentNotification({
    eventKey,
    template,
    recipient: order.email,
    orderId: order.id,
    subject,
    html,
    metadata: {
      orderNumber: order.order_number,
      refundAmountPaise: extra.refundAmountPaise ?? null,
      refundReference: extra.refundReference ?? null,
    },
    forceRetry: extra.forceRetry,
  });
}
