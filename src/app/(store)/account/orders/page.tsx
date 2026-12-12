import Link from "next/link";
import { ArrowRight, Package } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/auth";
import { getOrdersForUser } from "@/lib/commerce/orders";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = {
  title: "My Orders",
  robots: { index: false, follow: false },
};

const statusLabels: Record<string, string> = {
  pending: "Payment pending",
  paid: "Paid",
  failed: "Payment failed",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  pending_confirmation: "Awaiting confirmation",
  confirmed: "Confirmed",
  processing: "Processing",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

export default async function AccountOrdersPage() {
  const context = await getCurrentProfile();
  if (!context) return null;
  const orders = await getOrdersForUser(context.user.id).catch(() => []);

  return (
    <div>
      <p className="eyebrow text-[#8b631f]">Order history</p>
      <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
        My Orders
      </h1>
      <p className="mt-2 text-sm text-[#6c6253]">
        Track payment, preparation and delivery for every order.
      </p>

      {orders.length === 0 ? (
        <div className="mt-6 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-8 text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/40 text-[#9b7a3f]">
            <Package size={26} strokeWidth={1.3} />
          </span>
          <h2 className="mt-4 font-display text-2xl text-[#061322]">No orders yet</h2>
          <p className="mt-1 text-sm text-[#5c5548]">Your first ritual is waiting to be chosen.</p>
          <Link href="/fragrances" className="btn-gold mt-4">
            Explore Fragrances <ArrowRight size={15} />
          </Link>
        </div>
      ) : (
        <ul className="mt-5 space-y-3">
          {orders.map((order) => {
            const count = (order.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
            return (
              <li key={order.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link
                      href={`/account/orders/${order.order_number}`}
                      className="font-display text-xl font-semibold text-[#061322] hover:text-[#8b631f]"
                    >
                      {order.order_number}
                    </Link>
                    <p className="mt-0.5 text-[0.72rem] text-[#7b745f]">
                      Placed {formatDate(order.placed_at, true)} · {count} item{count === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`badge ${order.payment_status === "paid" ? "badge-success" : order.payment_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                      {statusLabels[order.payment_status] || order.payment_status}
                    </span>
                    <span className="badge badge-gold">{statusLabels[order.fulfilment_status] || order.fulfilment_status}</span>
                    {order.cancellation_request_status === "requested" && order.fulfilment_status !== "cancelled" && (
                      <span className="badge badge-danger">Cancellation requested</span>
                    )}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[#b98b43]/18 pt-3">
                  <p className="text-sm font-semibold text-[#061322]">{formatINR(order.total_paise)}</p>
                  <Link
                    href={`/account/orders/${order.order_number}`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#7a561d] hover:text-[#061322]"
                  >
                    View order <ArrowRight size={13} />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
