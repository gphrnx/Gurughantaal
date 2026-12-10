import Link from "next/link";
import { Package, Search } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = { title: "Orders" };

type SearchParams = Promise<{ q?: string; status?: string; reconciliation?: string; saved?: string; error?: string }>;

const paymentFilters = ["all", "pending", "paid", "partially_refunded", "failed", "refunded"] as const;

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const status = paymentFilters.includes((params.status || "all") as (typeof paymentFilters)[number])
    ? params.status || "all"
    : "all";

  const reconciliationOnly = params.reconciliation === "required";

  let query = supabase
    .from("orders")
    .select(
      "id, order_number, customer_name, email, payment_status, fulfilment_status, reconciliation_required, total_paise, placed_at, order_items(quantity)",
    )
    .order("placed_at", { ascending: false })
    .limit(100);

  if (status !== "all") query = query.eq("payment_status", status);
  if (reconciliationOnly) query = query.eq("reconciliation_required", true);

  const { data } = await query;
  const search = (params.q || "").trim().toLowerCase();
  const orders = (data ?? []).filter(
    (order) =>
      !search ||
      order.order_number.toLowerCase().includes(search) ||
      order.customer_name.toLowerCase().includes(search) ||
      order.email.toLowerCase().includes(search),
  );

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
        <div className="min-w-[220px] flex-1">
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
        <div className="mt-4 overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec]">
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
        </div>
      )}
    </div>
  );
}
