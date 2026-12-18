"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock3,
  CreditCard,
  ExternalLink,
  FileText,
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
  paymentMethod?: string;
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
  cancellationRequestedAt: string | null;
  cancellationReason: string | null;
  cancellationRequestStatus: "requested" | "approved" | "rejected" | null;
  cancellationReviewedAt: string | null;
  invoice: {
    invoiceNumber: string;
    issuedAt: string;
  } | null;
  items: Array<{
    id: string;
    productName: string;
    hindiName: string;
    sku?: string;
    variantLabel: string;
    productType: string;
    imageUrl: string | null;
    quantity: number;
    unitPricePaise: number;
    mrpPaise?: number;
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
  billingAddress: {
    fullName: string;
    phone: string;
    email: string;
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
  refunds?: Array<{
    id: string;
    amountPaise: number;
    status: string;
    reason: string;
    providerRefundId: string | null;
    processedAt: string | null;
    createdAt: string;
  }>;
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
  const [payInfo, setPayInfo] = useState("");
  const [paying, setPaying] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelSuccess, setCancelSuccess] = useState("");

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

  async function submitCancellation(event: React.FormEvent) {
    event.preventDefault();
    if (!order) return;
    setCancelling(true);
    setCancelError("");
    setCancelSuccess("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.orderNumber)}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: token || undefined,
          reason: cancelReason.trim() || undefined,
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        action?: "cancelled" | "requested";
        message?: string;
      };
      if (!response.ok || !data.ok) {
        setCancelError(data.message || "We could not submit your cancellation request.");
        return;
      }
      setCancelSuccess(
        data.action === "cancelled"
          ? "Your unpaid order has been cancelled and any reserved stock has been released."
          : "Your cancellation request has been submitted for review.",
      );
      setCancelOpen(false);
      setCancelReason("");
      await loadOrder();
    } catch {
      setCancelError("Network error. Please try again.");
    } finally {
      setCancelling(false);
    }
  }

  async function payNow() {
    if (!order) return;
    setPaying(true);
    setPayError("");
    setPayInfo("");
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
          if (verifyData.status === "pending_verification") {
            setPayInfo(
              verifyData.message ||
                "Your payment has been authorized and is awaiting confirmation. Please do not pay again.",
            );
            await loadOrder();
            return;
          }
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

  const reservationExpired =
    order.paymentStatus === "pending" &&
    order.fulfilmentStatus !== "cancelled" &&
    // eslint-disable-next-line react-hooks/purity
    Boolean(order.reservationExpiresAt && new Date(order.reservationExpiresAt).getTime() <= Date.now());

  const isCod = order.paymentMethod === "cod";

  const canPay =
    !isCod &&
    paymentsEnabled &&
    order.paymentStatus === "pending" &&
    order.fulfilmentStatus !== "cancelled" &&
    // eslint-disable-next-line react-hooks/purity
    Boolean(order.reservationExpiresAt && new Date(order.reservationExpiresAt).getTime() > Date.now());

  const canCancelDirectly =
    order.paymentStatus === "pending" && order.fulfilmentStatus !== "cancelled";
  const canRequestCancellation =
    ["paid", "partially_refunded"].includes(order.paymentStatus) &&
    ["pending_confirmation", "confirmed", "processing", "packed"].includes(order.fulfilmentStatus) &&
    order.cancellationRequestStatus !== "requested";
  const invoiceBaseUrl = `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  const invoiceInlineUrl = `${invoiceBaseUrl}${token ? "&" : "?"}inline=1`;

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-[#8b631f]">Order {order.orderNumber}</p>
          <h1 className="mt-1 font-display text-[clamp(2.5rem,5vw,3.8rem)] leading-none text-[#061322]">
            {order.reconciliationRequired && order.fulfilmentStatus !== "confirmed"
              ? "Payment received — under review"
              : order.paymentStatus === "paid" || (isCod && order.fulfilmentStatus !== "cancelled")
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
          {isCod && <span className="badge badge-gold">Cash on Delivery</span>}
          <span className={`badge ${order.paymentStatus === "paid" ? "badge-success" : order.paymentStatus === "failed" ? "badge-danger" : "badge-gold"}`}>
            {paymentLabels[order.paymentStatus]}
          </span>
          <span className="badge badge-gold">{fulfilmentLabels[order.fulfilmentStatus]}</span>
        </div>
      </div>

      {isCod && order.paymentStatus === "pending" && order.fulfilmentStatus !== "cancelled" && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#2f6b4f]/25 bg-[#2f6b4f]/7 p-4 text-sm leading-6 text-[#285b43]">
          <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
          <p>
            Cash on Delivery order confirmed. Please keep{" "}
            <strong>{formatINR(order.totalPaise)}</strong> ready in cash when your order is delivered.
          </p>
        </div>
      )}

      {order.paymentStatus === "paid" && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2f6b4f]/25 bg-[#2f6b4f]/7 p-4 text-sm leading-6 text-[#285b43]">
          <div className="flex items-start gap-3">
            <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
            <div>
              <p>
                Payment received. A confirmation has been recorded against this order. Dispatch
                details will appear here when your order ships.
              </p>
              {order.invoice && (
                <p className="mt-1 text-xs font-semibold">
                  Receipt #{order.invoice.invoiceNumber} · Issued {formatDate(order.invoice.issuedAt)}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={invoiceInlineUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
            >
              <FileText size={14} /> View receipt
            </a>
            <a
              href={invoiceBaseUrl}
              className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
            >
              Download PDF
            </a>
          </div>
        </div>
      )}

      {(order.paymentStatus === "partially_refunded" || order.paymentStatus === "refunded") && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
          <div className="text-xs text-[#5c5548]">
            {order.invoice ? (
              <span>
                Receipt <strong>#{order.invoice.invoiceNumber}</strong> · Issued{" "}
                {formatDate(order.invoice.issuedAt)}
              </span>
            ) : (
              <span>Order receipt available for download.</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={invoiceInlineUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
            >
              <FileText size={14} /> View receipt
            </a>
            <a
              href={invoiceBaseUrl}
              className="btn-outline-dark !min-h-9 !px-3.5 !py-1.5 !text-xs"
            >
              Download PDF
            </a>
          </div>
        </div>
      )}

      {order.refunds && order.refunds.length > 0 && (
        <section className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4" aria-label="Refund status">
          <h2 className="font-display text-xl text-[#061322]">Refunds</h2>
          <ul className="mt-2 divide-y divide-[#b98b43]/15">
            {order.refunds.map((refund) => (
              <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs text-[#5c5548]">
                <div>
                  <p className="font-semibold text-[#061322]">
                    {formatINR(refund.amountPaise)} · {refund.status.replaceAll("_", " ")}
                  </p>
                  <p className="text-[0.7rem] text-[#7b745f]">
                    {refund.reason}
                    {refund.providerRefundId ? ` · Ref: ${refund.providerRefundId}` : ""}
                  </p>
                </div>
                <span className="text-[0.7rem] text-[#7b745f]">
                  {formatDate(refund.processedAt || refund.createdAt, true)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {canPay && (
        <div className="mt-5 rounded-xl border border-[#b98b43]/40 bg-[#f7ecd5] p-4">
          <p className="flex items-start gap-2 text-sm leading-6 text-[#5c5548]">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-[#8b631f]" />
            Your payment is still pending. Stock is held until{" "}
            {order.reservationExpiresAt ? formatDate(order.reservationExpiresAt, true) : "the payment window closes"}.
          </p>
          {payInfo && (
            <p className="mt-2 rounded-lg border border-[#b98b43]/35 bg-[#fff9ec] px-3 py-2 text-xs leading-5 text-[#6b4d16]" role="status">
              {payInfo}
            </p>
          )}
          {payError && <p className="mt-2 text-xs leading-5 text-[#8f322b]" role="alert">{payError}</p>}
          <button type="button" onClick={payNow} disabled={paying} className="btn-gold mt-3">
            {paying ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
            {paying ? "Opening payment…" : "Complete payment"}
          </button>
        </div>
      )}

      {reservationExpired && (
        <div className="mt-5 rounded-xl border border-[#a33a32]/25 bg-[#a33a32]/7 p-4 text-sm leading-6 text-[#8f322b]" role="status">
          <p className="font-semibold">Payment window expired</p>
          <p className="mt-1 text-xs">
            The stock reservation window for this order closed before payment was completed. Please
            place a fresh order if you still wish to purchase these items.
          </p>
        </div>
      )}

      {order.fulfilmentStatus === "cancelled" && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#a33a32]/25 bg-[#a33a32]/7 p-4 text-sm leading-6 text-[#8f322b]">
          <Ban size={20} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              Order cancelled{order.cancelledAt ? ` on ${formatDate(order.cancelledAt, true)}` : ""}
            </p>
            <p className="mt-0.5 text-xs">
              {order.paymentStatus === "refunded"
                ? "Your payment has been refunded."
                : order.paymentStatus === "failed"
                  ? "No payment was captured for this order, and any reserved stock was released."
                  : "Fulfilment for this order has been closed."}
            </p>
          </div>
        </div>
      )}

      {order.cancellationRequestStatus === "requested" && order.fulfilmentStatus !== "cancelled" && (
        <div className="mt-5 flex items-start gap-3 rounded-xl border border-[#b98b43]/40 bg-[#fff3d6] p-4 text-sm leading-6 text-[#6b4d16]" role="status">
          <Clock3 size={20} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">
              Cancellation requested
              {order.cancellationRequestedAt ? ` on ${formatDate(order.cancellationRequestedAt, true)}` : ""}
            </p>
            <p className="mt-0.5 text-xs">
              Our team is reviewing your request before dispatch.
              {order.cancellationReason ? ` Reason: ${order.cancellationReason}` : ""}
            </p>
          </div>
        </div>
      )}

      {cancelSuccess && (
        <p className="mt-4 rounded-xl border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-4 py-3 text-xs text-[#285b43]" role="status">
          {cancelSuccess}
        </p>
      )}

      {order.paymentStatus === "failed" && order.fulfilmentStatus !== "cancelled" && (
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
                  {(order.shipment.estimatedDeliveryFrom || order.shipment.estimatedDeliveryTo) && (
                    <p className="mt-1 text-[0.7rem] text-[#6b5f4c]">
                      Estimated delivery:{" "}
                      {order.shipment.estimatedDeliveryFrom ? formatDate(order.shipment.estimatedDeliveryFrom) : "—"}
                      {order.shipment.estimatedDeliveryTo ? ` – ${formatDate(order.shipment.estimatedDeliveryTo)}` : ""}
                    </p>
                  )}
                  {order.shipment.shippedAt && (
                    <p className="mt-0.5 text-[0.7rem] text-[#6b5f4c]">
                      Shipped {formatDate(order.shipment.shippedAt, true)}
                    </p>
                  )}
                  {order.shipment.deliveredAt && (
                    <p className="mt-0.5 text-[0.7rem] font-medium text-[#285b43]">
                      Delivered {formatDate(order.shipment.deliveredAt, true)}
                    </p>
                  )}
                  {order.shipment.trackingUrl && (
                    <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="link-gold mt-1 inline-flex items-center gap-1">
                      Track shipment <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              )}
              <div className="mt-4 border-t border-[#b98b43]/20 pt-3">
                <p className="text-[0.68rem] font-semibold uppercase tracking-wider text-[#7b745f]">
                  Timeline
                </p>
                <ol className="mt-2 space-y-1.5">
                  <li className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5548]">
                    <span className="font-medium text-[#061322]">Order placed</span>
                    <span className="text-[0.7rem] text-[#7b745f]">{formatDate(order.placedAt, true)}</span>
                  </li>
                  {order.history.map((entry) => (
                    <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5548]">
                      <span className="font-medium text-[#061322]">
                        {entry.to_fulfilment_status
                          ? fulfilmentLabels[entry.to_fulfilment_status as FulfilmentStatus] ||
                            entry.to_fulfilment_status.replaceAll("_", " ")
                          : entry.to_payment_status
                            ? paymentLabels[entry.to_payment_status as PaymentStatus] || entry.to_payment_status
                            : "Status updated"}
                      </span>
                      <span className="text-[0.7rem] text-[#7b745f]">{formatDate(entry.created_at, true)}</span>
                    </li>
                  ))}
                </ol>
              </div>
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
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold text-[#061322]">{formatINR(item.lineTotalPaise)}</p>
                    {item.mrpPaise && item.mrpPaise > item.unitPricePaise && (
                      <p className="text-[0.68rem] text-[#7b745f] line-through">
                        {formatINR(item.mrpPaise * item.quantity)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {(order.address || order.billingAddress) && (
            <div className={`grid gap-5 ${order.billingAddress ? "sm:grid-cols-2" : ""}`}>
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
              {order.billingAddress && (
                <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
                  <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
                    <FileText size={19} className="text-[#8b631f]" /> Billing address
                  </h2>
                  <address className="mt-2 text-sm not-italic leading-6 text-[#5c5548]">
                    <span className="font-semibold text-[#061322]">{order.billingAddress.fullName}</span>
                    <br />
                    {order.billingAddress.line1}
                    {order.billingAddress.line2 ? <>, {order.billingAddress.line2}</> : null}
                    {order.billingAddress.landmark ? <>, near {order.billingAddress.landmark}</> : null}
                    <br />
                    {order.billingAddress.city}, {order.billingAddress.state} {order.billingAddress.postalCode}
                    <br />
                    {order.billingAddress.country} · {order.billingAddress.phone}
                  </address>
                </section>
              )}
            </div>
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

          {(canCancelDirectly || canRequestCancellation) && (
            <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5 text-[0.72rem] leading-5 text-[#6b5f4c]">
              <h2 className="font-display text-xl text-[#061322]">
                {canCancelDirectly ? "Cancel order" : "Need to cancel?"}
              </h2>
              <p className="mt-1.5">
                {canCancelDirectly
                  ? "Since payment has not been completed, you can cancel this order immediately."
                  : "Your order has not been dispatched yet. You can request cancellation for review."}
              </p>
              {!cancelOpen ? (
                <button
                  type="button"
                  onClick={() => setCancelOpen(true)}
                  className="mt-3 w-full rounded-lg border border-[#a33a32]/40 bg-white/70 px-3 py-2 text-xs font-semibold text-[#8b322b] hover:bg-white"
                >
                  {canCancelDirectly ? "Cancel unpaid order" : "Request cancellation"}
                </button>
              ) : (
                <form onSubmit={submitCancellation} className="mt-3 space-y-2.5">
                  <div>
                    <label htmlFor="cancel-reason-input" className="field-label">
                      Reason (optional)
                    </label>
                    <textarea
                      id="cancel-reason-input"
                      rows={2}
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                      placeholder="Ordered by mistake, changing address…"
                      className="field resize-y !text-xs"
                      maxLength={500}
                    />
                  </div>
                  {cancelError && (
                    <p className="text-xs text-[#8f322b]" role="alert">
                      {cancelError}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={cancelling}
                      className="flex-1 rounded-lg bg-[#8b322b] px-3 py-2 text-xs font-semibold text-white hover:bg-[#732822] disabled:opacity-60"
                    >
                      {cancelling ? "Submitting…" : canCancelDirectly ? "Confirm cancel" : "Submit request"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCancelOpen(false);
                        setCancelError("");
                      }}
                      className="rounded-lg border border-[#c99a42]/35 px-3 py-2 text-xs text-[#5c5548]"
                    >
                      Keep order
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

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
