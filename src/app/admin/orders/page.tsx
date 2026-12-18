import Link from "next/link";
import { Package, Search } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = { title: "Orders" };

type SearchParams = Promise<{
  q?: string;
  status?: string;
  fulfilment?: string;
  cancellation?: string;
  reconciliation?: string;
  page?: string;
  saved?: string;
  error?: string;
}>;

const paymentFilters = ["all", "pending", "paid", "partially_refunded", "failed", "refunded"] as const;
const fulfilmentFilters = [
  "all",
  "pending_confirmation",
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
  "returned",
] as const;
const PAGE_SIZE = 25;

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const status = paymentFilters.includes((params.status || "all") as (typeof paymentFilters)[number])
    ? params.status || "all"
    : "all";
  const fulfilment = fulfilmentFilters.includes(
    (params.fulfilment || "all") as (typeof fulfilmentFilters)[number],
  )
    ? params.fulfilment || "all"
    : "all";

  const reconciliationOnly = params.reconciliation === "required";
  const cancellationOnly = params.cancellation === "requested";
  const rawSearch = (params.q || "").trim();
  const safeSearch = rawSearch.replace(/[,()%_\\]/g, "").slice(0, 80);
  const page = Math.max(1, Number.parseInt(params.page || "1", 10) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  let query = supabase
    .from("orders")
    .select(
      "id, order_number, customer_name, email, payment_status, fulfilment_status, reconciliation_required, cancellation_request_status, total_paise, placed_at, order_items(quantity)",
      { count: "exact" },
    )
    .order("placed_at", { ascending: false })
    .range(from, to);

  if (status !== "all") query = query.eq("payment_status", status);
  if (fulfilment !== "all") query = query.eq("fulfilment_status", fulfilment);
  if (reconciliationOnly) query = query.eq("reconciliation_required", true);
  if (cancellationOnly) query = query.eq("cancellation_request_status", "requested");
  if (safeSearch) {
    query = query.or(
      `order_number.ilike.%${safeSearch}%,customer_name.ilike.%${safeSearch}%,email.ilike.%${safeSearch}%`,
    );
  }

  const { data, count } = await query;
  const orders = data ?? [];
  const totalCount = count ?? orders.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const buildPageHref = (nextPage: number) => {
    const sp = new URLSearchParams();
    if (rawSearch) sp.set("q", rawSearch);
    if (status !== "all") sp.set("status", status);
    if (fulfilment !== "all") sp.set("fulfilment", fulfilment);
    if (reconciliationOnly) sp.set("reconciliation", "required");
    if (cancellationOnly) sp.set("cancellation", "requested");
    if (nextPage > 1) sp.set("page", String(nextPage));
    const qs = sp.toString();
    return `/admin/orders${qs ? `?${qs}` : ""}`;
  };

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Fulfilment</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Orders
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Payment status is driven by verified Razorpay events. Update fulfilment only after the
          order is genuinely ready.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Order updated.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          The order could not be updated.
        </p>
      )}

      <form className="mt-5 flex flex-wrap items-end gap-2" method="get">
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label htmlFor="order-search" className="field-label">Search</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input id="order-search" name="q" defaultValue={params.q || ""} placeholder="Order number, name or email" className="field !min-h-[42px] !pl-9" />
          </div>
        </div>
        <div>
          <label htmlFor="order-status" className="field-label">Payment</label>
          <select id="order-status" name="status" defaultValue={status} className="field !min-h-[42px]">
            <option value="all">All</option>
            <option value="pending">Pending</option>
            <option value="paid">Paid</option>
            <option value="partially_refunded">Partially refunded</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
        <div>
          <label htmlFor="order-fulfilment" className="field-label">Fulfilment</label>
          <select id="order-fulfilment" name="fulfilment" defaultValue={fulfilment} className="field !min-h-[42px]">
            <option value="all">All</option>
            <option value="pending_confirmation">Awaiting confirmation</option>
            <option value="confirmed">Confirmed</option>
            <option value="processing">Processing</option>
            <option value="packed">Packed</option>
            <option value="shipped">Shipped</option>
            <option value="delivered">Delivered</option>
            <option value="cancelled">Cancelled</option>
            <option value="returned">Returned</option>
          </select>
        </div>
        <div>
          <label htmlFor="order-cancellation" className="field-label">Cancellations</label>
          <select id="order-cancellation" name="cancellation" defaultValue={cancellationOnly ? "requested" : "all"} className="field !min-h-[42px]">
            <option value="all">All</option>
            <option value="requested">Requested</option>
          </select>
        </div>
        <div>
          <label htmlFor="order-reconciliation" className="field-label">Reconciliation</label>
          <select id="order-reconciliation" name="reconciliation" defaultValue={reconciliationOnly ? "required" : "all"} className="field !min-h-[42px]">
            <option value="all">All</option>
            <option value="required">Needs review</option>
          </select>
        </div>
        <button type="submit" className="btn-outline-dark">Apply</button>
      </form>

      {orders.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <Package size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No matching orders</p>
          <p className="mt-1 text-sm text-[#5c5548]">
            Orders appear here after a verified checkout.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-3 md:hidden">
            {orders.map((order) => {
              const itemCount = (order.order_items ?? []).reduce(
                (sum, item) => sum + Number(item.quantity),
                0,
              );
              return (
                <article key={order.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link href={`/admin/orders/${order.order_number}`} className="font-semibold text-[#061322]">
                        {order.order_number}
                      </Link>
                      <p className="text-[0.68rem] text-[#7b745f]">
                        {order.customer_name} · {itemCount} item{itemCount === 1 ? "" : "s"}
                      </p>
                      <p className="text-[0.65rem] text-[#857b6a]">{formatDate(order.placed_at, true)}</p>
                    </div>
                    <span className="font-semibold text-[#061322]">{formatINR(order.total_paise)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className={`badge ${order.payment_status === "paid" ? "badge-success" : order.payment_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                      {order.payment_status}
                    </span>
                    <span className="badge badge-gold">{order.fulfilment_status.replaceAll("_", " ")}</span>
                    {order.reconciliation_required && <span className="badge badge-danger">reconcile</span>}
                    {order.cancellation_request_status === "requested" && order.fulfilment_status !== "cancelled" && (
                      <span className="badge badge-danger">cancel req</span>
                    )}
                    <Link href={`/admin/orders/${order.order_number}`} className="ml-auto text-xs font-semibold text-[#7a561d]">
                      Manage →
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-4 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#b98b43]/25 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
                <th className="px-4 py-3 font-semibold">Order</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Payment</th>
                <th className="px-4 py-3 font-semibold">Fulfilment</th>
                <th className="px-4 py-3 font-semibold">Total</th>
                <th className="px-4 py-3 text-right font-semibold">Open</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const itemCount = (order.order_items ?? []).reduce(
                  (sum, item) => sum + Number(item.quantity),
                  0,
                );
                return (
                  <tr key={order.id} className="border-b border-[#b98b43]/12 last:border-0">
                    <td className="px-4 py-3">
                      <Link href={`/admin/orders/${order.order_number}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                        {order.order_number}
                      </Link>
                      <p className="text-[0.66rem] text-[#7b745f]">
                        {formatDate(order.placed_at, true)} · {itemCount} item{itemCount === 1 ? "" : "s"}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-[0.78rem] text-[#061322]">{order.customer_name}</p>
                      <p className="text-[0.66rem] text-[#7b745f]">{order.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${order.payment_status === "paid" ? "badge-success" : order.payment_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {order.payment_status}
                      </span>
                      {order.reconciliation_required && (
                        <span className="badge badge-danger ml-1">reconcile</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className="badge badge-gold">{order.fulfilment_status.replaceAll("_", " ")}</span>
                      {order.cancellation_request_status === "requested" && order.fulfilment_status !== "cancelled" && (
                        <span className="badge badge-danger ml-1">cancel req</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[0.78rem] font-semibold text-[#061322]">
                      {formatINR(order.total_paise)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/admin/orders/${order.order_number}`} className="text-[0.7rem] font-semibold text-[#7a561d] hover:text-[#061322]">
                        Manage →
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {totalCount > PAGE_SIZE && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#b98b43]/20 px-4 py-3 text-xs text-[#6b5f4c]">
              <span>
                Showing {from + 1}–{Math.min(from + orders.length, totalCount)} of {totalCount} orders
              </span>
              <div className="flex items-center gap-2">
                {page > 1 && (
                  <Link href={buildPageHref(page - 1)} className="btn-outline-dark !min-h-8 !px-3 !py-1 !text-xs">
                    Previous
                  </Link>
                )}
                <span>
                  Page {page} of {totalPages}
                </span>
                {page < totalPages && (
                  <Link href={buildPageHref(page + 1)} className="btn-outline-dark !min-h-8 !px-3 !py-1 !text-xs">
                    Next
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
        </>
      )}
    </div>
  );
}
