import { NextResponse } from "next/server";
import { supabaseConfigured } from "@/lib/env";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { getOrderForAccess } from "@/lib/commerce/orders";
import { generateOrderReceiptPdf } from "@/lib/commerce/invoices";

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
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const inline = url.searchParams.get("inline") === "1" || url.searchParams.get("disposition") === "inline";

  const [auth, profileContext] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  const {
    data: { user },
  } = auth ? await auth.auth.getUser() : { data: { user: null } };

  const isStaff = Boolean(profileContext?.isAdmin);

  let order = null as Awaited<ReturnType<typeof getOrderForAccess>>["order"];
  if (isStaff) {
    const admin = createAdminClient();
    const { data } = await admin
      .from("orders")
      .select(
        `id, order_number, user_id, customer_name, email, phone, payment_status,
         fulfilment_status, reconciliation_required, subtotal_paise, discount_paise, tax_paise, shipping_paise, total_paise,
         coupon_code, customer_note, billing_address, placed_at, paid_at, cancelled_at, reservation_expires_at,
         order_items(id, product_name, hindi_name, sku, variant_label, product_type, image_url,
           quantity, unit_price_paise, mrp_paise, tax_paise, line_total_paise),
         order_addresses(full_name, phone, email, line1, line2, landmark, city, state, postal_code, country),
         payments(id, status, provider_order_id, provider_payment_id, amount_paise, method, created_at),
         shipments(id, courier_name, tracking_number, tracking_url, status, estimated_delivery_from,
           estimated_delivery_to, shipped_at, delivered_at),
         order_status_history(id, to_payment_status, to_fulfilment_status, note, created_at)`,
      )
      .eq("order_number", orderNumber.trim().toUpperCase())
      .maybeSingle();
    order = data as typeof order;
  } else {
    const access = await getOrderForAccess({
      orderNumber,
      token,
      userId: user?.id,
    });
    order = access.order;
  }

  if (!order) {
    return NextResponse.json({ ok: false, message: "Order not found." }, { status: 404 });
  }

  if (!["paid", "partially_refunded", "refunded"].includes(order.payment_status)) {
    return NextResponse.json(
      { ok: false, message: "Order receipt is available after payment is confirmed." },
      { status: 409 },
    );
  }

  const admin = createAdminClient();
  const { data: invoiceMeta, error: invoiceError } = await admin.rpc("issue_order_invoice", {
    p_order_id: order.id,
  });

  if (invoiceError || !invoiceMeta) {
    return NextResponse.json(
      { ok: false, message: "Could not issue order receipt." },
      { status: 500 },
    );
  }

  const issued = invoiceMeta as { invoice_number: string; issued_at: string };
  const address = Array.isArray(order.order_addresses)
    ? order.order_addresses[0]
    : order.order_addresses;

  const pdfBytes = await generateOrderReceiptPdf({
    orderNumber: order.order_number,
    invoiceNumber: issued.invoice_number,
    issuedAt: issued.issued_at,
    placedAt: order.placed_at,
    paidAt: order.paid_at,
    paymentStatus: order.payment_status,
    customerName: order.customer_name,
    email: order.email,
    phone: order.phone,
    subtotalPaise: order.subtotal_paise,
    discountPaise: order.discount_paise,
    taxPaise: order.tax_paise,
    shippingPaise: order.shipping_paise,
    totalPaise: order.total_paise,
    couponCode: order.coupon_code,
    address: address
      ? {
          fullName: address.full_name,
          line1: address.line1,
          line2: address.line2,
          city: address.city,
          state: address.state,
          postalCode: address.postal_code,
          country: address.country,
        }
      : null,
    billingAddress: order.billing_address
      ? {
          fullName: order.billing_address.fullName,
          line1: order.billing_address.line1,
          line2: order.billing_address.line2 ?? null,
          city: order.billing_address.city,
          state: order.billing_address.state,
          postalCode: order.billing_address.postalCode,
          country: order.billing_address.country,
        }
      : null,
    items: (order.order_items ?? []).map((item) => ({
      productName: item.product_name,
      variantLabel: item.variant_label,
      sku: item.sku,
      quantity: item.quantity,
      unitPricePaise: item.unit_price_paise,
      lineTotalPaise: item.line_total_paise,
    })),
  });

  const disposition = inline ? "inline" : "attachment";
  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="Gurughantaal-Receipt-${order.order_number}.pdf"`,
      "Cache-Control": "private, no-store, max-age=0",
    },
  });
}
