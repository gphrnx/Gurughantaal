"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  CreditCard,
  Loader2,
  MapPin,
  Package,
  Truck,
} from "lucide-react";
import type { FulfilmentStatus, PaymentStatus } from "@/lib/types";
import { formatDate, formatINR } from "@/lib/utils";

type OrderView = {
  orderNumber: string;
  placedAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  reconciliationRequired?: boolean;
  customerName: string;
  email: string;
  phone: string;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  shippingPaise: number;
  totalPaise: number;
  couponCode: string | null;
  customerNote: string | null;
  reservationExpiresAt: string | null;
  items: Array<{
    id: string;
    productName: string;
    hindiName: string;
    variantLabel: string;
    productType: string;
    imageUrl: string | null;
    quantity: number;
    unitPricePaise: number;
    lineTotalPaise: number;
  }>;
  address: {
    fullName: string;
    phone: string;
    line1: string;
    line2: string | null;
    landmark: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  } | null;
  shipment: {
    courierName: string | null;
    trackingNumber: string | null;
    trackingUrl: string | null;
    status: string;
    estimatedDeliveryFrom: string | null;
    estimatedDeliveryTo: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
  } | null;
  history: Array<{
    id: string;
    to_payment_status: string | null;
    to_fulfilment_status: string | null;
    note: string | null;
    created_at: string;
  }>;
};

const paymentLabels: Record<PaymentStatus, string> = {
  pending: "Payment pending",
  paid: "Paid",
  failed: "Payment failed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const fulfilmentLabels: Record<FulfilmentStatus, string> = {
  pending_confirmation: "Awaiting confirmation",
  confirmed: "Confirmed",
  processing: "Being prepared",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

const timelineSteps: Array<{ key: FulfilmentStatus[]; label: string }> = [
  { key: ["pending_confirmation", "confirmed"], label: "Order confirmed" },
  { key: ["processing", "packed"], label: "Preparing" },
  { key: ["shipped"], label: "Shipped" },
  { key: ["delivered"], label: "Delivered" },
];

export function OrderView({
  orderNumber,
  paymentsEnabled,
  authenticated = false,
}: {
  orderNumber: string;
  paymentsEnabled: boolean;
  authenticated?: boolean;
}) {
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token");
  const [token, setToken] = useState<string | null>(queryToken);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [payError, setPayError] = useState("");
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    if (!token) {
      const stored = window.localStorage.getItem(`vasudhaiva-order-${orderNumber}`);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored) setToken(stored);
    }
  }, [orderNumber, token, authenticated]);

  const loadOrder = useCallback(async () => {
    if (!token && !authenticated) {
      setLoading(false);
      setError("Open this order from the confirmation link or your account to view it.");
      return;
    }
    setLoading(true);
    try {
      const query = token ? `?token=${encodeURIComponent(token)}` : "";
      const response = await fetch(
        `/api/orders/${encodeURIComponent(orderNumber)}${query}`,
        { cache: "no-store" },
      );
      const data = (await response.json()) as { order?: OrderView; message?: string };
      if (!response.ok || !data.order) {
        setError(data.message || "We could not load this order.");
        return;
      }
      setOrder(data.order);
      setError("");
    } catch {
      setError("We could not load this order. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [orderNumber, token, authenticated]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadOrder();
  }, [loadOrder]);

  async function payNow() {
    if (!order) return;
    setPaying(true);
    setPayError("");
    try {
      const response = await fetch("/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: order.orderNumber, accessToken: token || undefined }),
      });
      const data = (await response.json()) as {
        message?: string;
        razorpayOrderId?: string;
        amountPaise?: number;
        keyId?: string;
        prefill?: { name: string; email: string; contact: string };
      };
      if (!response.ok || !data.razorpayOrderId || !data.keyId) {
        setPayError(data.message || "We could not start payment.");
        return;
      }

      const loaded = await new Promise<boolean>((resolve) => {
        if (window.Razorpay) return resolve(true);
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
      });
      if (!loaded || !window.Razorpay) {
        setPayError("The secure payment window could not load. Please try again.");
        return;
      }

      const instance = new window.Razorpay({
        key: data.keyId,
        amount: data.amountPaise,
        currency: "INR",
        name: "Vasudhaiva",
        description: `Order ${order.orderNumber}`,
        order_id: data.razorpayOrderId,
        prefill: data.prefill,
        theme: { color: "#8b631f" },
        handler: async (result: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          const verify = await fetch("/api/payments/razorpay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpayOrderId: result.razorpay_order_id,
              razorpayPaymentId: result.razorpay_payment_id,
              razorpaySignature: result.razorpay_signature,
              orderNumber: order.orderNumber,
              accessToken: token || undefined,
            }),
          });
          const verifyData = (await verify.json()) as { message?: string; status?: string };
          if (!verify.ok || verifyData.status !== "paid") {
            setPayError(verifyData.message || "Payment could not be verified. Please contact support.");
            return;
          }
          await loadOrder();
        },
        modal: {
          ondismiss: () => setPaying(false),
        },
      });
      instance.on("payment.failed", () => {
        setPaying(false);
        setPayError("The payment attempt failed. No successful charge was confirmed.");
      });
      instance.open();
    } catch {
      setPayError("Network error. Please try again.");
    } finally {
      setPaying(false);
    }
  }

  if (loading) {
    return (
      <div className="container-page py-16">
        <div className="mx-auto h-72 max-w-3xl animate-pulse rounded-2xl border border-[#c99a42]/25 bg-[#f3e4c7]" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="container-page py-16 text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/35 text-[#9b7a3f]">
          <AlertTriangle size={26} />
        </span>
        <h1 className="mt-4 font-display text-4xl text-[#061322]">Order unavailable</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#5c5548]">{error}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href="/track-order" className="btn-gold">
            Track an order
          </Link>
          <Link href="/contact" className="btn-outline-dark">
            Contact support
          </Link>
        </div>
      </div>
    );
  }

  const activeStep = (() => {
    if (order.fulfilmentStatus === "cancelled") return -1;
    if (order.fulfilmentStatus === "delivered") return 3;
    if (order.fulfilmentStatus === "shipped") return 2;
    if (order.fulfilmentStatus === "processing" || order.fulfilmentStatus === "packed") return 1;
    return 0;
  })();

  const canPay =
    paymentsEnabled &&
    order.paymentStatus === "pending" &&
    order.fulfilmentStatus !== "cancelled" &&
    // eslint-disable-next-line react-hooks/purity
    Boolean(order.reservationExpiresAt && new Date(order.reservationExpiresAt).getTime() > Date.now());

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-[#8b631f]">Order {order.orderNumber}</p>
          <h1 className="mt-1 font-display text-[clamp(2.5rem,5vw,3.8rem)] leading-none text-[#061322]">
            {order.reconciliationRequired && order.fulfilmentStatus !== "confirmed"
              ? "Payment received — under review"
              : order.paymentStatus === "paid"
                ? "Thank you for your order"
                : "Your order"}
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">Placed on {formatDate(order.placedAt, true)}</p>
          {order.reconciliationRequired && order.fulfilmentStatus !== "confirmed" && (
            <p className="mt-3 max-w-xl rounded-lg border border-[#b98b43]/40 bg-[#fff3d6] px-3.5 py-2.5 text-xs leading-5 text-[#6b4d16]" role="status">
              Your payment was received, but this order requires manual verification before
              fulfilment can be confirmed. Our team has been notified and will follow up or issue a
              refund. Please do not pay again.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <span className={`badge ${order.paymentStatus === "paid" ? "badge-success" : order.paymentStatus === "failed" ? "badge-danger" : "badge-gold"}`}>
            {paymentLabels[order.paymentStatus]}
          </span>
          <span className="badge badge-gold">{fulfilmentLabels[order.fulfilmentStatus]}</span>
        </div>
      </div>

      {order.paymentStatus === "paid" && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2f6b4f]/25 bg-[#2f6b4f]/7 p-4 text-sm leading-6 text-[#285b43]">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
            <p>
              Payment received. A confirmation has been recorded against this order. Dispatch
              details will appear here when your order ships.
            </p>
          </div>
          <a
            href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice${token ? `?token=${encodeURIComponent(token)}` : ""}`}
            className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
          >
            Download receipt (PDF)
          </a>
        </div>
      )}

      {(order.paymentStatus === "partially_refunded" || order.paymentStatus === "refunded") && (
        <div className="mt-5 flex justify-end">
          <a
            href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice${token ? `?token=${encodeURIComponent(token)}` : ""}`}
            className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
          >
            Download receipt (PDF)
          </a>
        </div>
      )}

      {canPay && (
        <div className="mt-5 rounded-xl border border-[#b98b43]/40 bg-[#f7ecd5] p-4">
          <p className="flex items-start gap-2 text-sm leading-6 text-[#5c5548]">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-[#8b631f]" />
            Your payment is still pending. Stock is held until{" "}
            {order.reservationExpiresAt ? formatDate(order.reservationExpiresAt, true) : "the payment window closes"}.
          </p>
          {payError && <p className="mt-2 text-xs leading-5 text-[#8f322b]" role="alert">{payError}</p>}
          <button type="button" onClick={payNow} disabled={paying} className="btn-gold mt-3">
            {paying ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
            {paying ? "Opening payment…" : "Complete payment"}
          </button>
        </div>
      )}

      {order.paymentStatus === "failed" && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#a33a32]/25 bg-[#a33a32]/7 p-4 text-sm leading-6 text-[#8f322b]">
          <AlertTriangle size={20} className="mt-0.5 shrink-0" />
          <p>
            This payment did not complete and the order was closed. If money was debited, please
            contact us with the order number and payment reference.
          </p>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-5">
          {order.fulfilmentStatus !== "cancelled" && (
            <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
              <h2 className="font-display text-2xl text-[#061322]">Progress</h2>
              <ol className="mt-4 grid gap-3 sm:grid-cols-4">
                {timelineSteps.map((step, index) => {
                  const complete = index <= activeStep;
                  return (
                    <li key={step.label} className="flex items-center gap-2 sm:flex-col sm:items-start">
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border text-xs font-bold ${
                          complete
                            ? "border-[#2f6b4f] bg-[#2f6b4f] text-white"
                            : "border-[#b98b43]/40 bg-[#f7ecd5] text-[#8b7a5e]"
                        }`}
                      >
                        {complete ? <CheckCircle2 size={16} /> : index + 1}
                      </span>
                      <span className={`text-[0.72rem] ${complete ? "font-semibold text-[#061322]" : "text-[#7b745f]"}`}>
                        {step.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
              {order.shipment?.trackingNumber && (
                <div className="mt-4 rounded-lg border border-[#c99a42]/25 bg-[#f7ecd5] p-3 text-xs leading-5 text-[#5c5548]">
                  <p className="flex items-center gap-2 font-semibold text-[#061322]">
                    <Truck size={15} className="text-[#8b631f]" />
                    {order.shipment.courierName || "Courier"} · {order.shipment.trackingNumber}
                  </p>
                  {order.shipment.trackingUrl && (
                    <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="link-gold mt-1 inline-block">
                      Track shipment
                    </a>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Items</h2>
            <ul className="mt-3 divide-y divide-[#b98b43]/18">
              {order.items.map((item) => (
                <li key={item.id} className="flex gap-3 py-3">
                  <div className="relative h-16 w-14 shrink-0 overflow-hidden rounded-lg border border-[#c99a42]/25 bg-[#f1dfbd]">
                    {item.imageUrl ? (
                      <Image src={item.imageUrl} alt={item.productName} fill sizes="56px" className="object-cover" />
                    ) : (
                      <span className="grid h-full w-full place-items-center text-[#9b7a3f]">
                        <Package size={18} />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-lg font-semibold leading-tight text-[#061322]">{item.productName}</p>
                    <p className="text-[0.7rem] uppercase tracking-wider text-[#7b745f]">
                      {item.variantLabel} · {item.productType} · Qty {item.quantity}
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-semibold text-[#061322]">{formatINR(item.lineTotalPaise)}</p>
                </li>
              ))}
            </ul>
          </section>

          {order.address && (
            <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
              <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
                <MapPin size={19} className="text-[#8b631f]" /> Delivery address
              </h2>
              <address className="mt-2 text-sm not-italic leading-6 text-[#5c5548]">
                <span className="font-semibold text-[#061322]">{order.address.fullName}</span>
                <br />
                {order.address.line1}
                {order.address.line2 ? <>, {order.address.line2}</> : null}
                {order.address.landmark ? <>, near {order.address.landmark}</> : null}
                <br />
                {order.address.city}, {order.address.state} {order.address.postalCode}
                <br />
                {order.address.country} · {order.address.phone}
              </address>
            </section>
          )}
        </div>

        <aside className="h-fit space-y-4">
          <section className="rounded-xl border border-[#c99a42]/35 bg-[#f7ecd5] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <Row label="Subtotal" value={formatINR(order.subtotalPaise)} />
              {order.discountPaise > 0 && (
                <Row label={`Discount${order.couponCode ? ` (${order.couponCode})` : ""}`} value={`−${formatINR(order.discountPaise)}`} />
              )}
              <Row label="Shipping" value={order.shippingPaise === 0 ? "Free" : formatINR(order.shippingPaise)} />
              <Row label="Tax (included)" value={formatINR(order.taxPaise)} />
              <div className="flex items-baseline justify-between border-t border-[#b98b43]/25 pt-3">
                <dt className="font-semibold text-[#061322]">Total</dt>
                <dd className="font-display text-2xl font-semibold text-[#061322]">{formatINR(order.totalPaise)}</dd>
              </div>
            </dl>
            {order.customerNote && (
              <p className="mt-3 rounded-lg bg-white/45 p-3 text-[0.72rem] leading-5 text-[#6b5f4c]">
                <span className="font-semibold">Note:</span> {order.customerNote}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[#c99a42]/25 bg-[#fff9ec] p-5 text-[0.72rem] leading-5 text-[#6b5f4c]">
            <h2 className="font-display text-xl text-[#061322]">Need help?</h2>
            <p className="mt-1.5">
              Quote order <strong>{order.orderNumber}</strong> when contacting support.
            </p>
            <Link href="/contact" className="link-gold mt-2 inline-block">
              Contact us
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[#5c5548]">{label}</dt>
      <dd className="font-medium text-[#061322]">{value}</dd>
    </div>
  );
}
