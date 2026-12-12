"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Loader2, PackageSearch, Truck } from "lucide-react";
import type { FulfilmentStatus, PaymentStatus } from "@/lib/types";
import { formatDate, formatINR } from "@/lib/utils";

type TrackedOrder = {
  orderNumber: string;
  placedAt: string;
  paymentStatus: PaymentStatus;
  fulfilmentStatus: FulfilmentStatus;
  totalPaise: number;
  itemCount: number;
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

const paymentLabels: Record<PaymentStatus, string> = {
  pending: "Payment pending",
  paid: "Paid",
  failed: "Payment failed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
};

const trackTimelineSteps: Array<{ label: string }> = [
  { label: "Confirmed" },
  { label: "Preparing" },
  { label: "Shipped" },
  { label: "Delivered" },
];

function getTrackActiveStep(status: FulfilmentStatus) {
  if (status === "cancelled" || status === "returned") return -1;
  if (status === "delivered") return 3;
  if (status === "shipped") return 2;
  if (status === "processing" || status === "packed") return 1;
  return 0;
}

export function TrackOrderForm() {
  const [orderNumber, setOrderNumber] = useState("");
  const [email, setEmail] = useState("");
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setOrder(null);
    try {
      const response = await fetch("/api/orders/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber, email }),
      });
      const data = (await response.json()) as { order?: TrackedOrder; message?: string };
      if (!response.ok || !data.order) {
        setError(data.message || "No order matched those details.");
        return;
      }
      setOrder(data.order);
    } catch {
      setError("We could not check that order. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
      <form onSubmit={onSubmit} className="rounded-xl border border-[#c99a42]/35 bg-[#fff9ec] p-5 sm:p-6">
        <p className="eyebrow text-[#8b631f]">Order lookup</p>
        <h2 className="mt-1 font-display text-3xl text-[#061322]">Find your order</h2>
        <p className="mt-2 text-xs leading-5 text-[#756b5b]">
          Enter the order number from your confirmation and the email address used at checkout.
        </p>
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="track-order" className="field-label">Order number</label>
            <input
              id="track-order"
              value={orderNumber}
              onChange={(event) => setOrderNumber(event.target.value.toUpperCase())}
              placeholder="VQ-YYYYMMDD-000000"
              autoComplete="off"
              className="field"
              required
            />
          </div>
          <div>
            <label htmlFor="track-email" className="field-label">Email address</label>
            <input
              id="track-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              className="field"
              required
            />
          </div>
        </div>
        {error && <p className="mt-3 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-xs leading-5 text-[#8f322b]" role="alert">{error}</p>}
        <button type="submit" disabled={loading} className="btn-gold mt-4 w-full">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <PackageSearch size={16} />}
          {loading ? "Checking…" : "Track Order"}
        </button>
      </form>

      <div className="rounded-xl border border-[#c99a42]/30 bg-[#f7ecd5] p-5 sm:p-6">
        {order ? (
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="eyebrow text-[#8b631f]">Order {order.orderNumber}</p>
                <h2 className="mt-1 font-display text-3xl text-[#061322]">{fulfilmentLabels[order.fulfilmentStatus]}</h2>
                <p className="mt-1 text-xs text-[#756b5b]">Placed {formatDate(order.placedAt, true)}</p>
              </div>
              <span className={`badge ${order.paymentStatus === "paid" ? "badge-success" : order.paymentStatus === "failed" ? "badge-danger" : "badge-gold"}`}>
                {paymentLabels[order.paymentStatus]}
              </span>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-white/50 p-3">
                <dt className="text-[0.68rem] uppercase tracking-wider text-[#7b745f]">Items</dt>
                <dd className="mt-0.5 font-semibold text-[#061322]">{order.itemCount}</dd>
              </div>
              <div className="rounded-lg bg-white/50 p-3">
                <dt className="text-[0.68rem] uppercase tracking-wider text-[#7b745f]">Total</dt>
                <dd className="mt-0.5 font-semibold text-[#061322]">{formatINR(order.totalPaise)}</dd>
              </div>
            </dl>

            {order.fulfilmentStatus !== "cancelled" && order.fulfilmentStatus !== "returned" && (
              <ol className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {trackTimelineSteps.map((step, index) => {
                  const complete = index <= getTrackActiveStep(order.fulfilmentStatus);
                  return (
                    <li key={step.label} className="flex items-center gap-2 rounded-lg bg-white/50 px-2.5 py-2">
                      <span
                        className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-[0.65rem] font-bold ${
                          complete ? "bg-[#2f6b4f] text-white" : "bg-[#e9d8b5] text-[#7b6a4e]"
                        }`}
                      >
                        {complete ? "✓" : index + 1}
                      </span>
                      <span className={`text-xs ${complete ? "font-semibold text-[#061322]" : "text-[#7b745f]"}`}>
                        {step.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}

            {order.shipment ? (
              <div className="mt-4 rounded-lg border border-[#c99a42]/30 bg-[#fff9ec] p-4 text-sm leading-6 text-[#5c5548]">
                <p className="flex items-center gap-2 font-semibold text-[#061322]">
                  <Truck size={17} className="text-[#8b631f]" />
                  {order.shipment.courierName || "Courier"}
                </p>
                {order.shipment.trackingNumber && <p className="mt-1 text-xs">Tracking: {order.shipment.trackingNumber}</p>}
                {(order.shipment.estimatedDeliveryFrom || order.shipment.estimatedDeliveryTo) && (
                  <p className="mt-1 text-xs text-[#6b5f4c]">
                    Estimated delivery:{" "}
                    {order.shipment.estimatedDeliveryFrom ? formatDate(order.shipment.estimatedDeliveryFrom) : "—"}
                    {order.shipment.estimatedDeliveryTo ? ` – ${formatDate(order.shipment.estimatedDeliveryTo)}` : ""}
                  </p>
                )}
                {order.shipment.shippedAt && (
                  <p className="mt-0.5 text-xs text-[#6b5f4c]">
                    Shipped {formatDate(order.shipment.shippedAt, true)}
                  </p>
                )}
                {order.shipment.deliveredAt && (
                  <p className="mt-0.5 text-xs font-medium text-[#285b43]">
                    Delivered {formatDate(order.shipment.deliveredAt, true)}
                  </p>
                )}
                {order.shipment.trackingUrl && (
                  <a href={order.shipment.trackingUrl} target="_blank" rel="noreferrer" className="link-gold mt-1 inline-block text-xs">
                    Open tracking page
                  </a>
                )}
              </div>
            ) : (
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-white/45 p-3 text-xs leading-5 text-[#6b5f4c]">
                <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-[#8b631f]" />
                Tracking details appear here once your order has been handed to the courier.
              </p>
            )}
          </div>
        ) : (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
            <span className="grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/40 text-[#9b7a3f]">
              <PackageSearch size={28} strokeWidth={1.3} />
            </span>
            <h2 className="mt-4 font-display text-2xl text-[#061322]">Order status, in one place</h2>
            <p className="mt-2 max-w-sm text-xs leading-5 text-[#6b5f4c]">
              Once your order is confirmed, you can follow its progress here. For payment or
              delivery questions, <Link href="/contact" className="link-gold">contact us</Link>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
