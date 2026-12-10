import Link from "next/link";
import { ArrowRight, Heart, MapPin, Package, UserRound } from "lucide-react";
import { getCurrentProfile, createAuthClient } from "@/lib/supabase/auth";
import { getOrdersForUser } from "@/lib/commerce/orders";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = {
  title: "My Account",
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

export default async function AccountPage() {
  const context = await getCurrentProfile();
  if (!context) return null;

  const [orders, supabase] = await Promise.all([
    getOrdersForUser(context.user.id).catch(() => []),
    createAuthClient(),
  ]);
  const { count: addressCount } = supabase
    ? await supabase
        .from("addresses")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.user.id)
    : { count: 0 };

  const paidOrders = orders.filter((order) => order.payment_status === "paid");
  const lifetime = paidOrders.reduce((sum, order) => sum + Number(order.total_paise), 0);
  const recent = orders.slice(0, 3);
  const firstName = (context.profile?.full_name || "").split(" ")[0] || "there";

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Your space</p>
          <h1 className="mt-1 font-display text-[clamp(2.4rem,4.5vw,3.6rem)] leading-none text-[#061322]">
            Namaste, {firstName}
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Manage your details, follow orders and keep your favourite fragrances close.
          </p>
        </div>
        <Link href="/fragrances" className="btn-gold">
          Continue shopping <ArrowRight size={15} />
        </Link>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat icon={Package} label="Orders placed" value={String(orders.length)} href="/account/orders" />
        <Stat icon={Package} label="Paid value" value={formatINR(lifetime)} href="/account/orders" />
        <Stat icon={MapPin} label="Saved addresses" value={String(addressCount ?? 0)} href="/account/addresses" />
      </div>

      <section className="mt-6 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-2xl text-[#061322]">Recent orders</h2>
          <Link href="/account/orders" className="text-xs font-semibold text-[#7a561d] hover:text-[#061322]">
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-[#c99a42]/35 p-6 text-center">
            <p className="text-sm text-[#5c5548]">You have not placed an order yet.</p>
            <Link href="/fragrances" className="btn-outline-dark mt-3">
              Explore Fragrances
            </Link>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[#b98b43]/18">
            {recent.map((order) => {
              const count = (order.order_items ?? []).reduce((sum, item) => sum + item.quantity, 0);
              return (
                <li key={order.id}>
                  <Link
                    href={`/account/orders/${order.order_number}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 transition hover:text-[#8b631f]"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#061322]">{order.order_number}</p>
                      <p className="text-[0.7rem] text-[#7b745f]">
                        {formatDate(order.placed_at)} · {count} item{count === 1 ? "" : "s"}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="badge badge-gold">{statusLabels[order.payment_status] || order.payment_status}</span>
                      <span className="text-sm font-semibold text-[#061322]">{formatINR(order.total_paise)}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <QuickLink href="/account/profile" icon={UserRound} title="Profile details" text="Update your name, phone and password." />
        <QuickLink href="/account/addresses" icon={MapPin} title="Addresses" text="Manage delivery addresses." />
        <QuickLink href="/wishlist" icon={Heart} title="Wishlist" text="Return to fragrances you saved." />
      </div>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: typeof Package;
  label: string;
  value: string;
  href: string;
}) {
  return (
    <Link href={href} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 transition hover:border-[#c99a42]">
      <span className="flex items-center gap-2 text-[0.68rem] uppercase tracking-wider text-[#7b745f]">
        <Icon size={14} className="text-[#8b631f]" /> {label}
      </span>
      <p className="mt-1.5 font-display text-3xl text-[#061322]">{value}</p>
    </Link>
  );
}

function QuickLink({
  href,
  icon: Icon,
  title,
  text,
}: {
  href: string;
  icon: typeof Package;
  title: string;
  text: string;
}) {
  return (
    <Link href={href} className="group rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 transition hover:border-[#c99a42]">
      <Icon size={18} className="text-[#8b631f]" />
      <p className="mt-2 font-display text-xl text-[#061322] group-hover:text-[#8b631f]">{title}</p>
      <p className="mt-0.5 text-[0.72rem] leading-5 text-[#6b5f4c]">{text}</p>
    </Link>
  );
}
