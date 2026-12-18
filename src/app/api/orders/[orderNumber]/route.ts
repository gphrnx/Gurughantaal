import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/env";
import { createAuthClient } from "@/lib/supabase/auth";
import { getOrderForAccess } from "@/lib/commerce/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  if (!supabaseConfigured) {
    return NextResponse.json(
      { ok: false, message: "The store is not configured yet." },
      { status: 503 },
    );
  }

  const { orderNumber } = await params;
  const token = new URL(request.url).searchParams.get("token");

  const auth = await createAuthClient();
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  const access = await getOrderForAccess({
    orderNumber: orderNumber.trim().toUpperCase(),
    token,
    userId: user?.id,
  });

  if (!access.order) {
    return NextResponse.json({ ok: false, message: "Order not found." }, { status: 404 });
  }

  const order = access.order;
  const address = Array.isArray(order.order_addresses)
    ? order.order_addresses[0]
    : order.order_addresses;
  const invoice = Array.isArray(order.invoices) ? order.invoices[0] : order.invoices;

  return NextResponse.json(
    {
      ok: true,
      order: {
        orderNumber: order.order_number,
        placedAt: order.placed_at,
        paidAt: order.paid_at,
        cancelledAt: order.cancelled_at,
        cancellationRequestedAt: order.cancellation_requested_at ?? null,
        cancellationReason: order.cancellation_reason ?? null,
        cancellationRequestStatus: order.cancellation_request_status ?? null,
        cancellationReviewedAt: order.cancellation_reviewed_at ?? null,
        paymentStatus: order.payment_status,
        paymentMethod: order.payment_method ?? "razorpay",
        fulfilmentStatus: order.fulfilment_status,
        reconciliationRequired: Boolean(order.reconciliation_required),
        customerName: order.customer_name,
        email: order.email,
        phone: order.phone,
        subtotalPaise: order.subtotal_paise,
        discountPaise: order.discount_paise,
        taxPaise: order.tax_paise,
        shippingPaise: order.shipping_paise,
        totalPaise: order.total_paise,
        couponCode: order.coupon_code,
        customerNote: order.customer_note,
        reservationExpiresAt: order.reservation_expires_at,
        billingAddress: order.billing_address
          ? {
              fullName: order.billing_address.fullName,
              phone: order.billing_address.phone,
              email: order.billing_address.email,
              line1: order.billing_address.line1,
              line2: order.billing_address.line2 ?? null,
              landmark: order.billing_address.landmark ?? null,
              city: order.billing_address.city,
              state: order.billing_address.state,
              postalCode: order.billing_address.postalCode,
              country: order.billing_address.country,
            }
          : null,
        invoice: invoice
          ? {
              invoiceNumber: invoice.invoice_number,
              issuedAt: invoice.issued_at,
            }
          : null,
        items: (order.order_items ?? []).map((item) => ({
          id: item.id,
          productName: item.product_name,
          hindiName: item.hindi_name,
          sku: item.sku,
          variantLabel: item.variant_label,
          productType: item.product_type,
          imageUrl: item.image_url,
          quantity: item.quantity,
          unitPricePaise: item.unit_price_paise,
          mrpPaise: item.mrp_paise,
          taxPaise: item.tax_paise,
          lineTotalPaise: item.line_total_paise,
        })),
        address: address
          ? {
              fullName: address.full_name,
              phone: address.phone,
              email: address.email,
              line1: address.line1,
              line2: address.line2,
              landmark: address.landmark,
              city: address.city,
              state: address.state,
              postalCode: address.postal_code,
              country: address.country,
            }
          : null,
        shipment: (order.shipments ?? [])[0]
          ? {
              courierName: order.shipments[0].courier_name,
              trackingNumber: order.shipments[0].tracking_number,
              trackingUrl: order.shipments[0].tracking_url,
              status: order.shipments[0].status,
              estimatedDeliveryFrom: order.shipments[0].estimated_delivery_from,
              estimatedDeliveryTo: order.shipments[0].estimated_delivery_to,
              shippedAt: order.shipments[0].shipped_at,
              deliveredAt: order.shipments[0].delivered_at,
            }
          : null,
        refunds: (order.refunds ?? []).map((refund) => ({
          id: refund.id,
          amountPaise: refund.amount_paise,
          status: refund.status,
          reason: refund.reason,
          providerRefundId: refund.provider_refund_id,
          processedAt: refund.processed_at,
          createdAt: refund.created_at,
        })),
        history: (order.order_status_history ?? [])
          .toSorted((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
          .map((entry) => ({
            id: entry.id,
            to_payment_status: entry.to_payment_status,
            to_fulfilment_status: entry.to_fulfilment_status,
            created_at: entry.created_at,
          })),
      },
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
