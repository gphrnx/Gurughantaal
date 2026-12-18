import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Boxes,
  Calendar,
  IndianRupee,
  Mail,
  Package,
  ShoppingBag,
  TriangleAlert,
  Users,
} from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";

export const metadata = { title: "Admin dashboard" };

type SearchParams = Promise<{ error?: string; days?: string }>;
const DAY_WINDOWS = [7, 30, 90, 365] as const;

type DashboardMetrics = {
  days: number;
  gross_revenue_paise: number;
  refunded_paise: number;
  net_revenue_paise: number;
  paid_orders: number;
  window_revenue_paise: number;
  window_paid_orders: number;
  window_orders: number;
  average_order_paise: number;
  pending_payment_orders: number;
  customers: number;
  inventory_units: number;
  inventory_retail_paise: number;
  low_stock_variants: number;
  active_coupons: number;
  fulfilment_counts: Record<string, number>;
  payment_counts: Record<string, number>;
};

const errorMessages: Record<string, string> = {
  not_configured: "Supabase is not configured, so admin data cannot be loaded.",
  admin_required: "That action requires an administrator role.",
};

export default async function AdminDashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const parsedDays = Number.parseInt(params.days || "30", 10);
  const days = DAY_WINDOWS.includes(parsedDays as (typeof DAY_WINDOWS)[number]) ? parsedDays : 30;

  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);

  const [
    { count: totalOrders },
    { count: pendingOrders },
    { count: paidOrders },
    { count: productCount },
    { count: publishedProducts },
    { count: totalVariants },
    { count: activeVariants },
    { data: lowStockVariants },
    { count: newEnquiries },
    { data: recentOrders },
    { data: paidToday },
    { data: metricsData },
    { count: reconciliationCount },
    { data: recentActivity },
  ] = await Promise.all([
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("payment_status", "pending"),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("payment_status", "paid"),
    supabase.from("products").select("id", { count: "exact", head: true }),
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("status", "published"),
    supabase.from("product_variants").select("id", { count: "exact", head: true }),
    supabase
      .from("product_variants")
      .select("id", { count: "exact", head: true })
      .eq("active", true),
    supabase
      .from("product_variants")
      .select("id, stock_available, stock_reserved, low_stock_threshold")
      .eq("active", true)
      .limit(500),
    supabase
      .from("contact_enquiries")
      .select("id", { count: "exact", head: true })
      .eq("status", "new"),
    supabase
      .from("orders")
      .select("id, order_number, customer_name, payment_status, fulfilment_status, total_paise, placed_at")
      .order("placed_at", { ascending: false })
      .limit(6),
    supabase
      .from("orders")
      .select("total_paise")
      .eq("payment_status", "paid")
      .gte("paid_at", dayStart.toISOString()),
    supabase.rpc("admin_dashboard_metrics", { p_days: days }),
    supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("reconciliation_required", true),
    supabase
      .from("audit_logs")
      .select("id, action, entity_type, entity_id, created_at")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  const metrics = (metricsData ?? null) as DashboardMetrics | null;

  const revenueToday = (paidToday ?? []).reduce(
    (sum, order) => sum + Number(order.total_paise),
    0,
  );
  const computedLowStock = (lowStockVariants ?? []).filter(
    (variant: { stock_available: number; stock_reserved: number; low_stock_threshold: number }) =>
      Number(variant.stock_available) - Number(variant.stock_reserved) <=
      Number(variant.low_stock_threshold),
  ).length;
  const lowStockCount = metrics ? metrics.low_stock_variants : computedLowStock;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Operations</p>
          <h1 className="mt-1 font-display text-[clamp(2.4rem,4.5vw,3.6rem)] leading-none text-[#061322]">
            Dashboard
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            A live view of orders, catalogue readiness and customer enquiries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#c99a42]/35 bg-[#fff9ec] p-1 text-xs">
            <Calendar size={13} className="ml-1.5 text-[#8b631f]" />
            {DAY_WINDOWS.map((w) => (
              <Link
                key={w}
                href={`/admin?days=${w}`}
                className={`inline-flex min-h-8 items-center rounded-md px-2.5 py-1 font-semibold transition ${
                  days === w
                    ? "bg-[#0b2038] text-[#f7dfa4]"
                    : "text-[#5c5548] hover:bg-[#c99a42]/12"
                }`}
              >
                <span className={days === w ? "text-[#f7dfa4]" : ""}>
                  {w === 365 ? "1y" : `${w}d`}
                </span>
              </Link>
            ))}
          </div>
          <Link href="/admin/orders" className="btn-gold">
            Manage orders <ArrowRight size={15} />
          </Link>
        </div>
      </div>

      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "That action could not be completed."}
        </p>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric
          icon={Package}
          label="Orders"
          value={String(totalOrders ?? 0)}
          detail={`${pendingOrders ?? 0} awaiting payment`}
          href="/admin/orders"
        />
        <Metric
          icon={IndianRupee}
          label="Paid today"
          value={formatINR(revenueToday)}
          detail={`${paidOrders ?? 0} paid orders total`}
          href="/admin/orders?status=paid"
        />
        <Metric
          icon={ShoppingBag}
          label="Catalogue"
          value={`${publishedProducts ?? 0}/${productCount ?? 0}`}
          detail={`${activeVariants ?? 0}/${totalVariants ?? 0} active variants`}
          href="/admin/products"
        />
        <Metric
          icon={Mail}
          label="New enquiries"
          value={String(newEnquiries ?? 0)}
          detail="Awaiting a response"
          href="/admin/enquiries"
        />
      </div>

      {metrics ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            icon={IndianRupee}
            label={`Net revenue · ${metrics.days}d`}
            value={formatINR(metrics.window_revenue_paise)}
            detail={`${metrics.window_paid_orders} paid of ${metrics.window_orders} orders · refunds deducted`}
            href="/admin/orders?status=paid"
          />
          <Metric
            icon={ShoppingBag}
            label="Average order"
            value={formatINR(metrics.average_order_paise)}
            detail={`${formatINR(metrics.refunded_paise)} refunded in total`}
            href="/admin/orders?status=partially_refunded"
          />
          <Metric
            icon={Boxes}
            label="Inventory value"
            value={formatINR(metrics.inventory_retail_paise)}
            detail={`${metrics.inventory_units} sellable units · ${metrics.low_stock_variants} low stock`}
            href="/admin/inventory"
          />
          <Metric
            icon={Users}
            label="Customers"
            value={String(metrics.customers)}
            detail={`${metrics.active_coupons} active coupon${metrics.active_coupons === 1 ? "" : "s"}`}
            href="/admin/customers"
          />
        </div>
      ) : (
        <p className="mt-3 rounded-lg border border-[#b98b43]/30 bg-[#f7ecd5] px-3 py-2.5 text-[0.7rem] text-[#6b5f4c]">
          Revenue, refund and inventory totals need the latest database migration. Core order
          counts below are still live.
        </p>
      )}

      {(reconciliationCount ?? 0) > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#a33a32]/35 bg-[#fbeae7] p-4">
          <p className="flex items-center gap-2 text-sm text-[#8f322b]">
            <TriangleAlert size={18} className="text-[#8f322b]" />
            {reconciliationCount} order{reconciliationCount === 1 ? "" : "s"} flagged for payment
            reconciliation.
          </p>
          <Link href="/admin/orders?reconciliation=required" className="text-xs font-semibold text-[#8f322b] hover:text-[#061322]">
            Resolve reconciliation →
          </Link>
        </div>
      )}

      {lowStockCount > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#b98b43]/40 bg-[#f7ecd5] p-4">
          <p className="flex items-center gap-2 text-sm text-[#6b5f4c]">
            <TriangleAlert size={18} className="text-[#8b631f]" />
            {lowStockCount} variant{lowStockCount === 1 ? "" : "s"} at or below the low-stock
            threshold.
          </p>
          <Link href="/admin/inventory" className="text-xs font-semibold text-[#7a561d] hover:text-[#061322]">
            Review inventory →
          </Link>
        </div>
      )}

      {metrics && (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl text-[#061322]">Order fulfilment breakdown</h2>
              <Link href="/admin/orders" className="text-xs font-semibold text-[#7a561d] hover:text-[#061322]">
                All orders →
              </Link>
            </div>
            {Object.keys(metrics.fulfilment_counts ?? {}).length === 0 ? (
              <p className="mt-3 text-xs text-[#6b5f4c]">No orders recorded yet.</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {Object.entries(metrics.fulfilment_counts).map(([statusKey, count]) => (
                  <Link
                    key={statusKey}
                    href={`/admin/orders?fulfilment=${encodeURIComponent(statusKey)}`}
                    className="rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] px-3 py-2 transition hover:border-[#c99a42]"
                  >
                    <p className="truncate text-[0.62rem] uppercase tracking-wider text-[#7b745f]">
                      {statusKey.replaceAll("_", " ")}
                    </p>
                    <p className="mt-0.5 font-display text-2xl text-[#061322]">{count}</p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl text-[#061322]">Payment status breakdown</h2>
              <Link href="/admin/payments" className="text-xs font-semibold text-[#7a561d] hover:text-[#061322]">
                Payments →
              </Link>
            </div>
            {Object.keys(metrics.payment_counts ?? {}).length === 0 ? (
              <p className="mt-3 text-xs text-[#6b5f4c]">No payment records yet.</p>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {Object.entries(metrics.payment_counts).map(([statusKey, count]) => (
                  <Link
                    key={statusKey}
                    href={`/admin/payments?status=${encodeURIComponent(statusKey)}`}
                    className="rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] px-3 py-2 transition hover:border-[#c99a42]"
                  >
                    <p className="truncate text-[0.62rem] uppercase tracking-wider text-[#7b745f]">
                      {statusKey.replaceAll("_", " ")}
                    </p>
                    <p className="mt-0.5 font-display text-2xl text-[#061322]">{count}</p>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-2xl text-[#061322]">Recent orders</h2>
            <Link href="/admin/orders" className="text-xs font-semibold text-[#7a561d] hover:text-[#061322]">
              View all
            </Link>
          </div>
          {(recentOrders ?? []).length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-[#c99a42]/35 p-6 text-center text-sm text-[#5c5548]">
              No orders have been recorded yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#b98b43]/18">
              {(recentOrders ?? []).map((order) => (
                <li key={order.id}>
                  <Link
                    href={`/admin/orders/${order.order_number}`}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 transition hover:text-[#8b631f]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#061322]">{order.order_number}</p>
                      <p className="truncate text-[0.7rem] text-[#7b745f]">
                        {order.customer_name} · {formatDate(order.placed_at, true)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`badge ${order.payment_status === "paid" ? "badge-success" : order.payment_status === "failed" ? "badge-danger" : "badge-gold"}`}>
                        {order.payment_status}
                      </span>
                      <span className="badge badge-gold">{order.fulfilment_status.replaceAll("_", " ")}</span>
                      <span className="text-sm font-semibold text-[#061322]">{formatINR(order.total_paise)}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
            <Activity size={18} className="text-[#8b631f]" /> Recent activity
          </h2>
          {(recentActivity ?? []).length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-[#c99a42]/35 p-6 text-center text-sm text-[#5c5548]">
              No admin audit events recorded yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[#b98b43]/18">
              {(recentActivity ?? []).map((entry) => (
                <li key={entry.id} className="py-2.5">
                  <p className="text-xs font-semibold text-[#061322]">
                    {entry.action.replaceAll(".", " · ")}
                  </p>
                  <p className="text-[0.68rem] text-[#7b745f]">
                    {entry.entity_type}
                    {entry.entity_id ? ` (${entry.entity_id.slice(0, 8)}…)` : ""} ·{" "}
                    {formatDate(entry.created_at, true)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <QuickLink href="/admin/products" icon={ShoppingBag} title="Catalogue" text="Create products, pack prices and images." />
        <QuickLink href="/admin/inventory" icon={Boxes} title="Inventory" text="Adjust stock with an audit trail." />
        <QuickLink href="/admin/orders" icon={Package} title="Orders" text="Fulfil, cancel or refund an order." />
        <QuickLink href="/admin/coupons" icon={IndianRupee} title="Coupons" text="Control verified discount codes." />
        <QuickLink href="/admin/customers" icon={Users} title="Customers" text="Review value and assign store roles." />
      </div>
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  detail,
  href,
}: {
  icon: typeof Package;
  label: string;
  value: string;
  detail: string;
  href: string;
}) {
  return (
    <Link href={href} className="flex flex-col justify-between rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 transition hover:border-[#c99a42]">
      <div>
        <span className="flex items-center gap-2 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
          <Icon size={14} className="text-[#8b631f]" /> {label}
        </span>
        <p className="mt-1.5 font-display text-3xl text-[#061322]">{value}</p>
      </div>
      <p className="mt-0.5 text-[0.68rem] text-[#857b6a]">{detail}</p>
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
