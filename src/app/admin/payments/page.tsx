import Link from "next/link";
import { Bell, CheckCircle2, CreditCard, RefreshCw, RotateCcw, Search, ShieldCheck, TriangleAlert, Webhook, XCircle } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { emailConfigured, razorpayConfigured } from "@/lib/env";
import { formatDate, formatINR } from "@/lib/utils";
import { retryNotificationAction } from "../actions";

export const metadata = { title: "Payments & Notifications" };

type SearchParams = Promise<{
  tab?: string;
  q?: string;
  status?: string;
  from?: string;
  to?: string;
  saved?: string;
  error?: string;
}>;

const paymentStatuses = ["all", "pending", "paid", "partially_refunded", "failed", "refunded"] as const;
const tabs = ["payments", "refunds", "webhooks", "notifications"] as const;

export default async function AdminPaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const context = await getCurrentProfile();
  if (!context?.isAdmin) return null;

  const admin = createAdminClient();
  const activeTab = tabs.includes((params.tab || "payments") as (typeof tabs)[number])
    ? (params.tab as (typeof tabs)[number])
    : "payments";
  const status = paymentStatuses.includes((params.status || "all") as (typeof paymentStatuses)[number])
    ? params.status || "all"
    : "all";
  const rawSearch = (params.q || "").trim();
  const safeSearch = rawSearch.replace(/[,()%_\\]/g, "").slice(0, 80);
  const fromDate = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : "";
  const toDate = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : "";

  let matchedOrderIds: string[] | null = null;
  if (safeSearch) {
    const { data: matchingOrders } = await admin
      .from("orders")
      .select("id")
      .ilike("order_number", `%${safeSearch}%`)
      .limit(50);
    matchedOrderIds = (matchingOrders ?? []).map((o) => o.id);
  }

  let paymentsQuery = admin
    .from("payments")
    .select(
      `id, order_id, status, provider_order_id, provider_payment_id, amount_paise, method,
       signature_verified, signature_verified_at, error_code, error_description,
       initiation_status, captured_at, failed_at, created_at,
       orders!inner(order_number, customer_name, email)`,
    )
    .order("created_at", { ascending: false })
    .limit(60);

  if (status !== "all") paymentsQuery = paymentsQuery.eq("status", status);
  if (fromDate) paymentsQuery = paymentsQuery.gte("created_at", `${fromDate}T00:00:00.000Z`);
  if (toDate) paymentsQuery = paymentsQuery.lte("created_at", `${toDate}T23:59:59.999Z`);
  if (safeSearch) {
    const orParts = [
      `provider_order_id.ilike.%${safeSearch}%`,
      `provider_payment_id.ilike.%${safeSearch}%`,
    ];
    if (matchedOrderIds && matchedOrderIds.length > 0) {
      orParts.push(`order_id.in.(${matchedOrderIds.join(",")})`);
    }
    paymentsQuery = paymentsQuery.or(orParts.join(","));
  }

  let webhooksQuery = admin
    .from("payment_events")
    .select(
      "id, event_id, event_type, provider_order_id, provider_payment_id, signature_verified, processing_status, error_message, processed_at, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(60);

  if (safeSearch) {
    webhooksQuery = webhooksQuery.or(
      `provider_order_id.ilike.%${safeSearch}%,provider_payment_id.ilike.%${safeSearch}%,event_type.ilike.%${safeSearch}%`,
    );
  }

  let notificationsQuery = admin
    .from("notification_logs")
    .select(
      "id, event_key, template, recipient, status, attempts, last_error, order_id, created_at, sent_at, orders(order_number)",
    )
    .order("created_at", { ascending: false })
    .limit(60);

  if (safeSearch) {
    const orParts = [`recipient.ilike.%${safeSearch}%`, `event_key.ilike.%${safeSearch}%`];
    if (matchedOrderIds && matchedOrderIds.length > 0) {
      orParts.push(`order_id.in.(${matchedOrderIds.join(",")})`);
    }
    notificationsQuery = notificationsQuery.or(orParts.join(","));
  }

  let refundsQuery = admin
    .from("refunds")
    .select(
      "id, order_id, payment_id, amount_paise, status, operation_state, reconciliation_required, reconciliation_reason, reason, provider_refund_id, processed_at, created_at, orders!inner(order_number, customer_name)",
    )
    .order("created_at", { ascending: false })
    .limit(60);

  if (safeSearch) {
    const orParts = [`provider_refund_id.ilike.%${safeSearch}%`, `reason.ilike.%${safeSearch}%`];
    if (matchedOrderIds && matchedOrderIds.length > 0) {
      orParts.push(`order_id.in.(${matchedOrderIds.join(",")})`);
    }
    refundsQuery = refundsQuery.or(orParts.join(","));
  }

  const [
    { data: paymentsRows },
    { data: refundRows },
    { data: webhookRows },
    { data: notificationRows },
    { count: reconciliationOrdersCount },
  ] = await Promise.all([
    paymentsQuery,
    refundsQuery,
    webhooksQuery,
    notificationsQuery,
    admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("reconciliation_required", true),
  ]);

  const refunds = (refundRows ?? []) as unknown as Array<{
    id: string;
    order_id: string;
    payment_id: string;
    amount_paise: number;
    status: string;
    operation_state: string | null;
    reconciliation_required: boolean;
    reconciliation_reason: string | null;
    reason: string;
    provider_refund_id: string | null;
    processed_at: string | null;
    created_at: string;
    orders: { order_number: string; customer_name: string } | Array<{ order_number: string; customer_name: string }>;
  }>;

  const payments = (paymentsRows ?? []) as unknown as Array<{
    id: string;
    order_id: string;
    status: string;
    provider_order_id: string | null;
    provider_payment_id: string | null;
    amount_paise: number;
    method: string | null;
    signature_verified: boolean;
    signature_verified_at: string | null;
    error_code: string | null;
    error_description: string | null;
    initiation_status: string | null;
    captured_at: string | null;
    failed_at: string | null;
    created_at: string;
    orders: { order_number: string; customer_name: string; email: string } | Array<{ order_number: string; customer_name: string; email: string }>;
  }>;

  const webhooks = (webhookRows ?? []) as Array<{
    id: string;
    event_id: string;
    event_type: string;
    provider_order_id: string | null;
    provider_payment_id: string | null;
    signature_verified: boolean;
    processing_status: string;
    error_message: string | null;
    processed_at: string | null;
    created_at: string;
  }>;

  const notifications = (notificationRows ?? []) as unknown as Array<{
    id: string;
    event_key: string;
    template: string;
    recipient: string;
    status: string;
    attempts: number;
    last_error: string | null;
    order_id: string | null;
    created_at: string;
    sent_at: string | null;
    orders: { order_number: string } | Array<{ order_number: string }> | null;
  }>;

  const buildTabHref = (tab: (typeof tabs)[number]) => {
    const sp = new URLSearchParams();
    sp.set("tab", tab);
    if (rawSearch) sp.set("q", rawSearch);
    if (status !== "all") sp.set("status", status);
    if (fromDate) sp.set("from", fromDate);
    if (toDate) sp.set("to", toDate);
    return `/admin/payments?${sp.toString()}`;
  };

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow text-[#8b631f]">Finance &amp; Events</p>
          <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
            Payments &amp; Notifications
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Monitor Razorpay transactions, webhook deliveries, failure reasons, and Resend email logs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className={`badge ${razorpayConfigured ? "badge-success" : "badge-gold"}`}>
            Razorpay: {razorpayConfigured ? "Configured" : "Not configured"}
          </span>
          <span className={`badge ${emailConfigured ? "badge-success" : "badge-gold"}`}>
            Resend: {emailConfigured ? "Configured" : "Not configured"}
          </span>
        </div>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Notification retry completed.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          Action could not complete: {params.error.replaceAll("_", " ")}.
        </p>
      )}

      {(reconciliationOrdersCount ?? 0) > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#a33a32]/35 bg-[#fbeae7] px-4 py-3">
          <p className="flex items-center gap-2 text-xs font-medium text-[#8f322b]">
            <TriangleAlert size={16} />
            {reconciliationOrdersCount} order{reconciliationOrdersCount === 1 ? "" : "s"} flagged for payment or refund reconciliation.
          </p>
          <Link href="/admin/orders?reconciliation=required" className="text-xs font-semibold text-[#8f322b] hover:underline">
            Review in Orders →
          </Link>
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] px-4 py-3">
          <p className="text-[0.65rem] uppercase tracking-wider text-[#7b745f]">Paid in view</p>
          <p className="mt-1 font-display text-2xl text-[#061322]">
            {payments.filter((p) => p.status === "paid").length}
          </p>
          <p className="text-[0.68rem] text-[#857b6a]">
            {payments.filter((p) => p.status === "pending" || p.status === "failed").length} pending / failed
          </p>
        </div>
        <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] px-4 py-3">
          <p className="text-[0.65rem] uppercase tracking-wider text-[#7b745f]">Refunds</p>
          <p className="mt-1 font-display text-2xl text-[#061322]">{refunds.length}</p>
          <p className="text-[0.68rem] text-[#857b6a]">
            {formatINR(refunds.filter((r) => r.status === "processed").reduce((s, r) => s + Number(r.amount_paise), 0))} processed
          </p>
        </div>
        <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] px-4 py-3">
          <p className="text-[0.65rem] uppercase tracking-wider text-[#7b745f]">Webhook events</p>
          <p className="mt-1 font-display text-2xl text-[#061322]">{webhooks.length}</p>
          <p className="text-[0.68rem] text-[#857b6a]">
            {webhooks.filter((w) => w.processing_status === "failed").length} failed
          </p>
        </div>
        <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] px-4 py-3">
          <p className="text-[0.65rem] uppercase tracking-wider text-[#7b745f]">Email logs</p>
          <p className="mt-1 font-display text-2xl text-[#061322]">{notifications.length}</p>
          <p className="text-[0.68rem] text-[#857b6a]">
            {notifications.filter((n) => n.status === "failed").length} failed delivery
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2 border-b border-[#c99a42]/25 pb-3">
        <Link
          href={buildTabHref("payments")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "payments"
              ? "bg-[#0b2038] text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548]"
          }`}
        >
          <CreditCard size={14} /> Payments ({payments.length})
        </Link>
        <Link
          href={buildTabHref("refunds")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "refunds"
              ? "bg-[#0b2038] text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548]"
          }`}
        >
          <RotateCcw size={14} /> Refunds ({refunds.length})
        </Link>
        <Link
          href={buildTabHref("webhooks")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "webhooks"
              ? "bg-[#0b2038] text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548]"
          }`}
        >
          <Webhook size={14} /> Webhook Events ({webhooks.length})
        </Link>
        <Link
          href={buildTabHref("notifications")}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "notifications"
              ? "bg-[#0b2038] text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548]"
          }`}
        >
          <Bell size={14} /> Email Logs ({notifications.length})
        </Link>
      </div>

      <form className="mt-4 flex flex-wrap items-end gap-2" method="get">
        <input type="hidden" name="tab" value={activeTab} />
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label htmlFor="payment-search" className="field-label">Search</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input
              id="payment-search"
              name="q"
              defaultValue={rawSearch}
              placeholder="Order #, Razorpay order/payment ID, or email"
              className="field !min-h-[42px] !pl-9"
            />
          </div>
        </div>
        {activeTab === "payments" && (
          <>
            <div>
              <label htmlFor="payment-status" className="field-label">Status</label>
              <select id="payment-status" name="status" defaultValue={status} className="field !min-h-[42px]">
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="partially_refunded">Partially refunded</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>
            <div>
              <label htmlFor="payment-from" className="field-label">From</label>
              <input id="payment-from" name="from" type="date" defaultValue={fromDate} className="field !min-h-[42px]" />
            </div>
            <div>
              <label htmlFor="payment-to" className="field-label">To</label>
              <input id="payment-to" name="to" type="date" defaultValue={toDate} className="field !min-h-[42px]" />
            </div>
          </>
        )}
        <button type="submit" className="btn-gold !min-h-[42px]">Filter</button>
      </form>

      {activeTab === "payments" && (
        <>
          <div className="mt-5 space-y-3 md:hidden">
            {payments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-6 text-center text-sm text-[#6c6253]">
                No payment records match your filter.
              </div>
            ) : (
              payments.map((p) => {
                const ord = Array.isArray(p.orders) ? p.orders[0] : p.orders;
                return (
                  <article key={p.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/admin/orders/${ord?.order_number}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                          {ord?.order_number || p.order_id}
                        </Link>
                        <p className="text-[0.7rem] text-[#7b745f]">{formatDate(p.created_at, true)}</p>
                      </div>
                      <span className={`badge shrink-0 ${p.status === "paid" ? "badge-success" : p.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {p.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#5c5548]">{p.method || p.initiation_status || "—"}</span>
                      <span className="font-semibold text-[#061322]">{formatINR(p.amount_paise)}</span>
                    </div>
                    <div className="mt-2 space-y-1 border-t border-[#b98b43]/15 pt-2 font-mono text-[0.68rem] text-[#5c5548]">
                      <p className="truncate">Ord: {p.provider_order_id || "—"}</p>
                      <p className="truncate">Pay: {p.provider_payment_id || "—"}</p>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      {p.signature_verified ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#285b43]">
                          <ShieldCheck size={14} /> Verified
                        </span>
                      ) : (
                        <span className="text-[#7b745f]">Pending signature</span>
                      )}
                    </div>
                    {(p.error_description || p.error_code) && (
                      <p className="mt-1.5 text-[0.68rem] text-[#8f322b]">
                        {p.error_code ? `${p.error_code}: ` : ""}{p.error_description || ""}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
          <div className="mt-5 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#b98b43]/25 bg-[#f7ecd5] text-[0.65rem] uppercase tracking-[0.14em] text-[#7a561d]">
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Razorpay References</th>
                <th className="px-4 py-3">Signature</th>
                <th className="px-4 py-3">Method / Notes</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b98b43]/15">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#6c6253]">
                    No payment records match your filter.
                  </td>
                </tr>
              ) : (
                payments.map((p) => {
                  const ord = Array.isArray(p.orders) ? p.orders[0] : p.orders;
                  return (
                    <tr key={p.id} className="hover:bg-[#f7ecd5]/45">
                      <td className="px-4 py-3">
                        <Link href={`/admin/orders/${ord?.order_number}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                          {ord?.order_number || p.order_id}
                        </Link>
                        <p className="text-[0.68rem] text-[#7b745f]">{formatDate(p.created_at, true)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`badge ${p.status === "paid" ? "badge-success" : p.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                          {p.status.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[0.68rem] text-[#5c5548]">
                        <p>Ord: {p.provider_order_id || "—"}</p>
                        <p>Pay: {p.provider_payment_id || "—"}</p>
                      </td>
                      <td className="px-4 py-3">
                        {p.signature_verified ? (
                          <span className="inline-flex items-center gap-1 text-[#285b43] font-medium">
                            <ShieldCheck size={14} /> Verified
                          </span>
                        ) : (
                          <span className="text-[#7b745f]">Pending</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[#5c5548]">
                        <p>{p.method || p.initiation_status || "—"}</p>
                        {(p.error_description || p.error_code) && (
                          <p className="text-[0.68rem] text-[#8f322b]">
                            {p.error_code ? `${p.error_code}: ` : ""}{p.error_description || ""}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#061322]">
                        {formatINR(p.amount_paise)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {activeTab === "refunds" && (
        <>
          <div className="mt-5 space-y-3 md:hidden">
            {refunds.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-6 text-center text-sm text-[#6c6253]">
                No refund records match your filter.
              </div>
            ) : (
              refunds.map((r) => {
                const ord = Array.isArray(r.orders) ? r.orders[0] : r.orders;
                return (
                  <article key={r.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/admin/orders/${ord?.order_number}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                          {ord?.order_number || r.order_id}
                        </Link>
                        <p className="text-[0.7rem] text-[#7b745f]">
                          {ord?.customer_name} · {formatDate(r.processed_at || r.created_at, true)}
                        </p>
                      </div>
                      <span className={`badge shrink-0 ${r.status === "processed" ? "badge-success" : r.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {r.status}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-mono text-[0.68rem] text-[#5c5548]">{r.provider_refund_id || "—"}</span>
                      <span className="shrink-0 font-semibold text-[#061322]">{formatINR(r.amount_paise)}</span>
                    </div>
                    <p className="mt-2 text-xs text-[#5c5548]">{r.reason}</p>
                    {r.operation_state && (
                      <p className="mt-1 text-[0.68rem] text-[#7b745f]">{r.operation_state}</p>
                    )}
                    {r.reconciliation_required && (
                      <p className="mt-1 text-[0.68rem] font-medium text-[#8f322b]">
                        Reconciliation: {r.reconciliation_reason || "Required"}
                      </p>
                    )}
                  </article>
                );
              })
            )}
          </div>
          <div className="mt-5 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#b98b43]/25 bg-[#f7ecd5] text-[0.65rem] uppercase tracking-[0.14em] text-[#7a561d]">
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Provider Refund ID</th>
                <th className="px-4 py-3">Reason / Reconciliation</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b98b43]/15">
              {refunds.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-[#6c6253]">
                    No refund records match your filter.
                  </td>
                </tr>
              ) : (
                refunds.map((r) => {
                  const ord = Array.isArray(r.orders) ? r.orders[0] : r.orders;
                  return (
                    <tr key={r.id} className="hover:bg-[#f7ecd5]/45">
                      <td className="px-4 py-3">
                        <Link href={`/admin/orders/${ord?.order_number}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                          {ord?.order_number || r.order_id}
                        </Link>
                        <p className="text-[0.68rem] text-[#7b745f]">
                          {ord?.customer_name} · {formatDate(r.processed_at || r.created_at, true)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`badge ${r.status === "processed" ? "badge-success" : r.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                          {r.status}
                        </span>
                        {r.operation_state && (
                          <p className="mt-1 text-[0.65rem] text-[#7b745f]">{r.operation_state}</p>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[0.68rem] text-[#5c5548]">
                        {r.provider_refund_id || "—"}
                      </td>
                      <td className="px-4 py-3 text-[#5c5548]">
                        <p>{r.reason}</p>
                        {r.reconciliation_required && (
                          <p className="text-[0.68rem] font-medium text-[#8f322b]">
                            Reconciliation: {r.reconciliation_reason || "Required"}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#061322]">
                        {formatINR(r.amount_paise)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {activeTab === "webhooks" && (
        <>
          <div className="mt-5 space-y-3 md:hidden">
            {webhooks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-6 text-center text-sm text-[#6c6253]">
                No webhook events recorded yet.
              </div>
            ) : (
              webhooks.map((ev) => (
                <article key={ev.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#061322]">{ev.event_type}</p>
                      <p className="truncate font-mono text-[0.65rem] text-[#7b745f]">{ev.event_id}</p>
                    </div>
                    <span className={`badge shrink-0 ${ev.processing_status === "processed" ? "badge-success" : ev.processing_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                      {ev.processing_status}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1 font-mono text-[0.68rem] text-[#5c5548]">
                    <p className="truncate">Ord: {ev.provider_order_id || "—"}</p>
                    <p className="truncate">Pay: {ev.provider_payment_id || "—"}</p>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#b98b43]/15 pt-2 text-xs">
                    {ev.signature_verified ? (
                      <span className="inline-flex items-center gap-1 text-[#285b43]"><CheckCircle2 size={14} /> Valid</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#8f322b]"><XCircle size={14} /> Invalid</span>
                    )}
                    <span className="text-[0.68rem] text-[#7b745f]">{formatDate(ev.created_at, true)}</span>
                  </div>
                  {ev.error_message && <p className="mt-1.5 text-[0.68rem] text-[#8f322b]">{ev.error_message}</p>}
                </article>
              ))
            )}
          </div>
          <div className="mt-5 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[780px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#b98b43]/25 bg-[#f7ecd5] text-[0.65rem] uppercase tracking-[0.14em] text-[#7a561d]">
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Provider IDs</th>
                <th className="px-4 py-3">Signature</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Error / Notes</th>
                <th className="px-4 py-3 text-right">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b98b43]/15">
              {webhooks.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-[#6c6253]">
                    No webhook events recorded yet.
                  </td>
                </tr>
              ) : (
                webhooks.map((ev) => (
                  <tr key={ev.id} className="hover:bg-[#f7ecd5]/45">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#061322]">{ev.event_type}</p>
                      <p className="font-mono text-[0.65rem] text-[#7b745f]">{ev.event_id}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[0.68rem] text-[#5c5548]">
                      <p>Ord: {ev.provider_order_id || "—"}</p>
                      <p>Pay: {ev.provider_payment_id || "—"}</p>
                    </td>
                    <td className="px-4 py-3">
                      {ev.signature_verified ? (
                        <span className="inline-flex items-center gap-1 text-[#285b43]"><CheckCircle2 size={14} /> Valid</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#8f322b]"><XCircle size={14} /> Invalid</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${ev.processing_status === "processed" ? "badge-success" : ev.processing_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {ev.processing_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[#8f322b]">{ev.error_message || "—"}</td>
                    <td className="px-4 py-3 text-right text-[#7b745f]">{formatDate(ev.created_at, true)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {activeTab === "notifications" && (
        <>
          <div className="mt-5 space-y-3 md:hidden">
            {notifications.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-6 text-center text-sm text-[#6c6253]">
                No email notifications logged yet.
              </div>
            ) : (
              notifications.map((n) => {
                const ord = Array.isArray(n.orders) ? n.orders[0] : n.orders;
                return (
                  <article key={n.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#061322]">{n.template.replaceAll("_", " ")}</p>
                        <p className="truncate font-mono text-[0.65rem] text-[#7b745f]">{n.event_key}</p>
                      </div>
                      <span className={`badge shrink-0 ${n.status === "sent" ? "badge-success" : n.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {n.status}
                      </span>
                    </div>
                    <div className="mt-2 text-xs text-[#5c5548]">
                      <p className="truncate">{n.recipient}</p>
                      {ord?.order_number && (
                        <Link href={`/admin/orders/${ord.order_number}`} className="text-[0.7rem] font-semibold text-[#8b631f] hover:underline">
                          {ord.order_number}
                        </Link>
                      )}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#b98b43]/15 pt-2 text-[0.7rem] text-[#7b745f]">
                      <span>Attempts: {n.attempts}</span>
                      <span>{n.sent_at ? formatDate(n.sent_at, true) : formatDate(n.created_at, true)}</span>
                    </div>
                    {n.last_error && <p className="mt-1.5 text-[0.68rem] text-[#8f322b]">{n.last_error}</p>}
                    {n.status !== "sent" && n.order_id && (
                      <form action={retryNotificationAction} className="mt-2.5">
                        <input type="hidden" name="notificationId" value={n.id} />
                        <input type="hidden" name="returnTo" value="/admin/payments?tab=notifications" />
                        <button type="submit" className="btn-outline-dark !min-h-8 !px-3 !py-1 !text-[0.68rem]">
                          <RefreshCw size={12} /> Retry
                        </button>
                      </form>
                    )}
                  </article>
                );
              })
            )}
          </div>
          <div className="mt-5 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#b98b43]/25 bg-[#f7ecd5] text-[0.65rem] uppercase tracking-[0.14em] text-[#7a561d]">
                <th className="px-4 py-3">Template</th>
                <th className="px-4 py-3">Recipient &amp; Order</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Attempts / Error</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b98b43]/15">
              {notifications.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-[#6c6253]">
                    No email notifications logged yet.
                  </td>
                </tr>
              ) : (
                notifications.map((n) => {
                  const ord = Array.isArray(n.orders) ? n.orders[0] : n.orders;
                  return (
                    <tr key={n.id} className="hover:bg-[#f7ecd5]/45">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#061322]">{n.template.replaceAll("_", " ")}</p>
                        <p className="font-mono text-[0.65rem] text-[#7b745f]">{n.event_key}</p>
                      </td>
                      <td className="px-4 py-3 text-[#5c5548]">
                        <p>{n.recipient}</p>
                        {ord?.order_number && (
                          <Link href={`/admin/orders/${ord.order_number}`} className="text-[0.68rem] font-semibold text-[#8b631f] hover:underline">
                            {ord.order_number}
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`badge ${n.status === "sent" ? "badge-success" : n.status === "failed" ? "badge-danger" : "badge-gold"}`}>
                          {n.status}
                        </span>
                        <p className="mt-1 text-[0.65rem] text-[#7b745f]">
                          {n.sent_at ? formatDate(n.sent_at, true) : formatDate(n.created_at, true)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[#5c5548]">Attempts: {n.attempts}</p>
                        {n.last_error && <p className="text-[0.68rem] text-[#8f322b]">{n.last_error}</p>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {n.status !== "sent" && n.order_id && (
                          <form action={retryNotificationAction}>
                            <input type="hidden" name="notificationId" value={n.id} />
                            <input type="hidden" name="returnTo" value="/admin/payments?tab=notifications" />
                            <button type="submit" className="btn-outline-dark !min-h-8 !px-3 !py-1 !text-[0.68rem]">
                              <RefreshCw size={12} /> Retry
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
