import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban, MapPin, Package, ReceiptText, RotateCcw, Truck } from "lucide-react";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { razorpayConfigured } from "@/lib/env";
import { formatDate, formatINR } from "@/lib/utils";
import { cancelOrderAction, refundOrderAction, updateOrderAction } from "../../actions";

export const metadata = { title: "Order detail" };

type PageProps = {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ saved?: string; error?: string; refund?: string }>;
};

type AdminOrder = {
  id: string;
  order_number: string;
  customer_name: string;
  email: string;
  phone: string;
  payment_status: string;
  fulfilment_status: string;
  reconciliation_required?: boolean;
  reconciliation_reason?: string | null;
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  shipping_paise: number;
  total_paise: number;
  coupon_code: string | null;
  customer_note: string | null;
  placed_at: string;
  paid_at: string | null;
  reservation_expires_at: string | null;
  order_items: Array<{
    id: string;
    product_name: string;
    hindi_name: string;
    variant_label: string;
    sku: string;
    quantity: number;
    unit_price_paise: number;
    line_total_paise: number;
  }>;
  order_addresses:
    | {
        full_name: string;
        phone: string;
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
    status: string;
    provider_order_id: string | null;
    provider_payment_id: string | null;
    amount_paise: number;
    method: string | null;
    captured_at: string | null;
    created_at: string;
    initiation_status?: string | null;
    is_primary_capture?: boolean;
    allocation_status?: string | null;
  }>;
  shipments: Array<{
    id: string;
    courier_name: string | null;
    tracking_number: string | null;
    tracking_url: string | null;
    status: string;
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
  refunds: Array<{
    id: string;
    payment_id: string;
    amount_paise: number;
    status: string;
    operation_state?: string | null;
    reconciliation_required?: boolean;
    reconciliation_reason?: string | null;
    reason: string;
    provider_refund_id: string | null;
    processed_at: string | null;
    created_at: string;
  }>;
};

const fulfilmentOptions = [
  ["pending_confirmation", "Awaiting confirmation"],
  ["confirmed", "Confirmed"],
  ["processing", "Processing"],
  ["packed", "Packed"],
  ["shipped", "Shipped"],
  ["delivered", "Delivered"],
  ["returned", "Returned"],
] as const;

export default async function AdminOrderDetailPage({ params, searchParams }: PageProps) {
  const [{ orderNumber }, query] = await Promise.all([params, searchParams]);
  const [supabase, context] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  if (!supabase) return null;

  const { data } = await supabase
    .from("orders")
    .select(
      `id, order_number, customer_name, email, phone, payment_status, fulfilment_status,
       reconciliation_required, reconciliation_reason,
       subtotal_paise, discount_paise, tax_paise, shipping_paise, total_paise, coupon_code,
       customer_note, placed_at, paid_at, reservation_expires_at,
       order_items(id, product_name, hindi_name, variant_label, sku, quantity, unit_price_paise, line_total_paise),
       order_addresses(full_name, phone, line1, line2, landmark, city, state, postal_code, country),
       payments(id, status, provider_order_id, provider_payment_id, amount_paise, method, captured_at, created_at, initiation_status, is_primary_capture, allocation_status),
       shipments(id, courier_name, tracking_number, tracking_url, status, shipped_at, delivered_at),
       order_status_history(id, to_payment_status, to_fulfilment_status, note, created_at),
       refunds(id, payment_id, amount_paise, status, operation_state, reconciliation_required, reconciliation_reason, reason, provider_refund_id, processed_at, created_at)`,
    )
    .eq("order_number", orderNumber)
    .maybeSingle();

  if (!data) notFound();
  const order = data as unknown as AdminOrder;
  const address = Array.isArray(order.order_addresses) ? order.order_addresses[0] : order.order_addresses;
  const shipment = order.shipments?.[0] ?? null;
  const refunds = order.refunds ?? [];
  const refundedTotal = refunds
    .filter((refund) => refund.status === "processed")
    .reduce((sum, refund) => sum + Number(refund.amount_paise), 0);
  const committedRefundTotal = refunds
    .filter((refund) => ["initiated", "processing", "processed"].includes(refund.status))
    .reduce((sum, refund) => sum + Number(refund.amount_paise), 0);
  const canCancel =
    !["paid", "partially_refunded", "refunded"].includes(order.payment_status) &&
    order.fulfilment_status !== "cancelled";
  const refundablePayments = order.payments
    .filter(
      (payment) =>
        Boolean(payment.provider_payment_id) && ["paid", "partially_refunded"].includes(payment.status),
    )
    .map((payment) => {
      const paymentRefunds = refunds.filter((r) => r.payment_id === payment.id);
      const processed = paymentRefunds
        .filter((r) => r.status === "processed")
        .reduce((sum, r) => sum + Number(r.amount_paise), 0);
      const committed = paymentRefunds
        .filter((r) => ["initiated", "processing", "processed"].includes(r.status))
        .reduce((sum, r) => sum + Number(r.amount_paise), 0);
      const remaining = Math.max(0, Number(payment.amount_paise) - committed);
      return { payment, processed, reserved: committed - processed, remaining };
    })
    .filter((entry) => entry.remaining > 0);
  const primaryRefundable = refundablePayments[0] ?? null;
  const canRefund = Boolean(context?.isSuperAdmin && razorpayConfigured && primaryRefundable);
  const refundIdempotencyKey = crypto.randomUUID();

  return (
    <div>
      <Link href="/admin/orders" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
        <ArrowLeft size={14} /> Back to orders
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Order</p>
          <h1 className="mt-1 font-display text-[clamp(2.2rem,4vw,3.2rem)] leading-none text-[#061322]">
            {order.order_number}
          </h1>
          <p className="mt-1 text-[0.72rem] text-[#7b745f]">
            Placed {formatDate(order.placed_at, true)} · {order.customer_name}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge ${order.payment_status === "paid" ? "badge-success" : order.payment_status === "failed" ? "badge-danger" : "badge-gold"}`}>
            {order.payment_status}
          </span>
          <span className="badge badge-gold">{order.fulfilment_status.replaceAll("_", " ")}</span>
          {["paid", "partially_refunded", "refunded"].includes(order.payment_status) && (
            <a
              href={`/api/orders/${encodeURIComponent(order.order_number)}/invoice`}
              className="btn-outline-dark !min-h-8 !px-3 !py-1 !text-[0.68rem]"
            >
              Receipt PDF
            </a>
          )}
        </div>
      </div>

      {query.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          {query.saved === "cancelled"
            ? "Order cancelled. Reserved stock and coupon usage were released."
            : query.saved === "refund"
              ? "Refund confirmed by Razorpay and recorded against the payment."
              : query.saved === "refund_processing"
                ? "Refund initiated with Razorpay. The order status will finalise when the provider confirms it by webhook."
                : "Fulfilment updated and recorded in the order history."}
        </p>
      )}
      {query.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {orderErrorMessage(query.error)}
          {query.error === "refund_record_failed" && query.refund && (
            <span className="mt-1 block font-semibold">
              Razorpay refund reference: {query.refund}. Reconcile it manually before retrying.
            </span>
          )}
        </p>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
              <Package size={19} className="text-[#8b631f]" /> Items
            </h2>
            <ul className="mt-3 divide-y divide-[#b98b43]/18">
              {order.order_items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                  <div>
                    <p className="font-semibold text-[#061322]">{item.product_name}</p>
                    <p className="text-[0.68rem] text-[#7b745f]">
                      {item.hindi_name} · {item.variant_label} · {item.sku}
                    </p>
                  </div>
                  <div className="text-right text-[0.78rem]">
                    <p className="font-semibold text-[#061322]">{formatINR(item.line_total_paise)}</p>
                    <p className="text-[0.66rem] text-[#7b745f]">
                      {item.quantity} × {formatINR(item.unit_price_paise)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1.5 border-t border-[#b98b43]/25 pt-3 text-[0.78rem]">
              <Row label="Subtotal" value={formatINR(order.subtotal_paise)} />
              {order.discount_paise > 0 && (
                <Row label={`Discount${order.coupon_code ? ` (${order.coupon_code})` : ""}`} value={`−${formatINR(order.discount_paise)}`} />
              )}
              <Row label="Shipping" value={order.shipping_paise === 0 ? "Free" : formatINR(order.shipping_paise)} />
              <Row label="Tax (included)" value={formatINR(order.tax_paise)} />
              <div className="flex justify-between border-t border-[#b98b43]/25 pt-2 text-sm font-semibold text-[#061322]">
                <dt>Total</dt>
                <dd>{formatINR(order.total_paise)}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
              <MapPin size={19} className="text-[#8b631f]" /> Delivery
            </h2>
            {address ? (
              <address className="mt-2 text-[0.8rem] not-italic leading-6 text-[#5c5548]">
                <span className="font-semibold text-[#061322]">{address.full_name}</span>
                <br />
                {address.line1}
                {address.line2 ? <>, {address.line2}</> : null}
                {address.landmark ? <>, near {address.landmark}</> : null}
                <br />
                {address.city}, {address.state} {address.postal_code}
                <br />
                {address.country} · {address.phone}
              </address>
            ) : (
              <p className="mt-2 text-sm text-[#5c5548]">No delivery address recorded.</p>
            )}
            <div className="mt-3 grid gap-1 text-[0.72rem] text-[#6b5f4c] sm:grid-cols-2">
              <p><span className="font-semibold text-[#061322]">Email:</span> {order.email}</p>
              <p><span className="font-semibold text-[#061322]">Phone:</span> {order.phone}</p>
            </div>
            {order.customer_note && (
              <p className="mt-3 rounded-lg bg-[#f7ecd5] p-3 text-[0.72rem] leading-5 text-[#6b5f4c]">
                <span className="font-semibold">Customer note:</span> {order.customer_note}
              </p>
            )}
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Status history</h2>
            <ol className="mt-3 space-y-2">
              {(order.order_status_history ?? [])
                .slice()
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-[#b98b43]/18 bg-[#fdf6e8] p-2.5 text-[0.7rem] leading-5 text-[#5c5548]">
                    <span className="font-semibold text-[#061322]">
                      {entry.to_fulfilment_status?.replaceAll("_", " ") || entry.to_payment_status || "Update"}
                    </span>
                    <span className="text-[#857b6a]"> · {formatDate(entry.created_at, true)}</span>
                    {entry.note && <span className="block">{entry.note}</span>}
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-4">
          {order.fulfilment_status !== "cancelled" ? (
          <form action={updateOrderAction} className="rounded-xl border border-[#c99a42]/35 bg-[#f7ecd5] p-5">
            <input type="hidden" name="orderId" value={order.id} />
            <input type="hidden" name="orderNumber" value={order.order_number} />
            <h2 className="font-display text-2xl text-[#061322]">Fulfilment</h2>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="fulfilment" className="field-label">Status</label>
                <select id="fulfilment" name="fulfilmentStatus" defaultValue={order.fulfilment_status} className="field">
                  {fulfilmentOptions.map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="status-note" className="field-label">Internal note (optional)</label>
                <textarea id="status-note" name="note" rows={2} className="field resize-y" />
              </div>
              <div className="border-t border-[#b98b43]/25 pt-3">
                <p className="flex items-center gap-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-[#7b745f]">
                  <Truck size={14} /> Shipment
                </p>
                <div className="mt-2 space-y-2">
                  <input name="courierName" defaultValue={shipment?.courier_name || ""} placeholder="Courier name" className="field !min-h-[38px]" />
                  <input name="trackingNumber" defaultValue={shipment?.tracking_number || ""} placeholder="Tracking number" className="field !min-h-[38px]" />
                  <input name="trackingUrl" type="url" defaultValue={shipment?.tracking_url || ""} placeholder="https://…" className="field !min-h-[38px]" />
                </div>
              </div>
              <button type="submit" className="btn-gold w-full">Save fulfilment</button>
            </div>
          </form>
          ) : (
            <section className="rounded-xl border border-[#a33a32]/30 bg-[#fbeae7] p-5">
              <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
                <Ban size={18} className="text-[#8b322b]" /> Order cancelled
              </h2>
              <p className="mt-2 text-[0.72rem] leading-5 text-[#6b5f4c]">
                Fulfilment is closed for this order. Any captured payment must be handled through
                the refund flow above.
              </p>
            </section>
          )}

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="flex items-center gap-2 font-display text-xl text-[#061322]">
              <ReceiptText size={17} className="text-[#8b631f]" /> Payments
            </h2>
            {order.payments.length === 0 ? (
              <p className="mt-2 text-[0.72rem] text-[#6b5f4c]">No payment attempt recorded.</p>
            ) : (
              <ul className="mt-2 space-y-2 text-[0.68rem] leading-5 text-[#6b5f4c]">
                {order.payments.map((payment) => (
                  <li key={payment.id} className="rounded-lg border border-[#b98b43]/20 bg-[#fdf6e8] p-2.5">
                    <p className="font-semibold text-[#061322]">
                      {payment.status} · {formatINR(payment.amount_paise)}
                      {payment.allocation_status && payment.allocation_status !== "allocated"
                        ? ` · ${payment.allocation_status}`
                        : ""}
                    </p>
                    <p>Order ref: {payment.provider_order_id || "—"}</p>
                    <p>Payment ref: {payment.provider_payment_id || "—"}</p>
                    <p>
                      {payment.method || "method unknown"} · {formatDate(payment.created_at, true)}
                      {payment.initiation_status && payment.initiation_status !== "provider_order_created"
                        ? ` · ${payment.initiation_status}`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {refunds.length > 0 && (
              <div className="mt-3 border-t border-[#b98b43]/20 pt-3">
                <p className="text-[0.66rem] font-semibold uppercase tracking-wider text-[#7b745f]">
                  Refunds · {formatINR(refundedTotal)} recorded
                  {committedRefundTotal > refundedTotal
                    ? ` · ${formatINR(committedRefundTotal - refundedTotal)} processing`
                    : ""}
                </p>
                <ul className="mt-1.5 space-y-1.5">
                  {refunds.map((refund) => (
                    <li key={refund.id} className="rounded-lg border border-[#b98b43]/20 bg-[#fdf6e8] p-2.5">
                      <p className="font-semibold text-[#061322]">
                        {formatINR(refund.amount_paise)} · {refund.status}
                      </p>
                      <p>{refund.reason}</p>
                      <p>
                        {refund.provider_refund_id || "reference pending"} ·{" "}
                        {formatDate(refund.processed_at || refund.created_at, true)}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canRefund && primaryRefundable && (
              <form action={refundOrderAction} className="mt-3 space-y-2 border-t border-[#b98b43]/20 pt-3">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="orderNumber" value={order.order_number} />
                <input type="hidden" name="idempotencyKey" value={refundIdempotencyKey} />
                <p className="flex items-center gap-1.5 text-[0.66rem] font-semibold uppercase tracking-wider text-[#7b745f]">
                  <RotateCcw size={13} /> Issue refund
                </p>
                {refundablePayments.length > 1 ? (
                  <div>
                    <label htmlFor="refund-payment-id" className="field-label">Captured payment</label>
                    <select id="refund-payment-id" name="paymentId" className="field !min-h-[38px]">
                      {refundablePayments.map(({ payment, remaining }) => (
                        <option key={payment.id} value={payment.id}>
                          {payment.provider_payment_id} · {payment.allocation_status === "excess_duplicate" ? "Excess duplicate" : "Primary"} · {formatINR(remaining)} left
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <input type="hidden" name="paymentId" value={primaryRefundable.payment.id} />
                )}
                <p className="text-[0.62rem] text-[#6b5f4c]">
                  Captured: {formatINR(primaryRefundable.payment.amount_paise)} · Processed: {formatINR(primaryRefundable.processed)} · Reserved/pending: {formatINR(primaryRefundable.reserved)} · Remaining: <strong>{formatINR(primaryRefundable.remaining)}</strong>
                </p>
                <div>
                  <label htmlFor="refund-amount" className="field-label">Amount (₹)</label>
                  <input
                    id="refund-amount"
                    name="amountRupees"
                    type="number"
                    min={0.01}
                    step="0.01"
                    max={Math.max(0.01, primaryRefundable.remaining / 100)}
                    required
                    className="field !min-h-[38px]"
                  />
                </div>
                <div>
                  <label htmlFor="refund-reason" className="field-label">Reason</label>
                  <input id="refund-reason" name="reason" required className="field !min-h-[38px]" placeholder="Customer return, damaged item…" />
                </div>
                <button type="submit" className="btn-dark w-full !min-h-9 !text-[0.7rem]">
                  Refund via Razorpay
                </button>
                <p className="text-[0.6rem] leading-4 text-[#857b6a]">
                  Refund capacity is reserved transactionally before calling Razorpay. Timeout or uncertain outcomes remain reserved until reconciled.
                </p>
              </form>
            )}

            {!razorpayConfigured && order.payment_status !== "pending" && (
              <p className="mt-3 text-[0.62rem] leading-4 text-[#8b631f]">
                Razorpay keys are not configured in this environment, so refunds are unavailable.
              </p>
            )}

            <p className="mt-3 text-[0.62rem] leading-4 text-[#857b6a]">
              Payment status cannot be edited here. Captures come from verified Razorpay events
              and refunds from the verified refund flow.
            </p>
          </section>

          {canCancel && (
            <form action={cancelOrderAction} className="rounded-xl border border-[#a33a32]/30 bg-[#fbeae7] p-4">
              <input type="hidden" name="orderId" value={order.id} />
              <input type="hidden" name="orderNumber" value={order.order_number} />
              <h2 className="flex items-center gap-2 font-display text-xl text-[#061322]">
                <Ban size={17} className="text-[#8b322b]" /> Cancel order
              </h2>
              <p className="mt-1 text-[0.68rem] leading-5 text-[#6b5f4c]">
                Use this for an unpaid order. Stock reservations and coupon usage are released
                transactionally.
              </p>
              <label htmlFor="cancel-reason" className="field-label mt-2">Reason (optional)</label>
              <input id="cancel-reason" name="reason" className="field !min-h-[38px]" placeholder="Customer requested cancellation" />
              <button type="submit" className="mt-2 w-full rounded-lg border border-[#a33a32]/40 bg-white/60 px-3 py-2 text-[0.7rem] font-semibold text-[#8b322b] hover:bg-white">
                Cancel unpaid order
              </button>
            </form>
          )}

          {order.reservation_expires_at && order.payment_status === "pending" && (
            <section className="rounded-xl border border-[#b98b43]/35 bg-[#f7ecd5] p-4 text-[0.7rem] leading-5 text-[#6b5f4c]">
              Stock reservation expires {formatDate(order.reservation_expires_at, true)}.
            </section>
          )}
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

function orderErrorMessage(code: string) {
  const messages: Record<string, string> = {
    paid_order_not_cancellable: "A paid order cannot be cancelled without a refund.",
    order_cancel_failed: "The order cancellation could not be completed.",
    razorpay_not_configured: "Razorpay is not configured in this environment, so refunds are unavailable.",
    invalid_refund_amount: "Enter a refund amount greater than zero.",
    refund_reason_required: "A reason is required for every refund.",
    payment_reference_missing: "This payment has no Razorpay payment reference to refund.",
    payment_not_refundable: "This payment is no longer refundable.",
    refund_exceeds_payment: "The refund cannot exceed the captured payment amount.",
    refund_provider_failed: "Razorpay rejected the refund. No refund was recorded.",
    refund_missing_reference: "Razorpay did not return a refund reference. Check the dashboard before retrying.",
    refund_record_failed: "Razorpay issued the refund but it could not be recorded locally.",
    reconciliation_pending: "This order is flagged for payment reconciliation. Resolve reconciliation before issuing a refund or fulfilling.",
    refund_in_progress: "Another refund is already in progress for this payment.",
    refund_outcome_unknown: "The Razorpay refund request timed out or returned an uncertain outcome. Refund capacity remains reserved and will be reconciled automatically.",
    refund_reconciliation_required: "This refund requires manual reconciliation against the Razorpay Dashboard before retrying.",
    order_not_paid: "Fulfilment cannot advance until payment is confirmed.",
    invalid_fulfilment_transition: "That fulfilment status transition is not permitted for the current order state.",
    invalid_tracking_url: "Enter a valid http:// or https:// tracking URL.",
    shipment_update_failed: "The shipment details could not be saved.",
  };
  return messages[code] || "The order could not be updated.";
}
