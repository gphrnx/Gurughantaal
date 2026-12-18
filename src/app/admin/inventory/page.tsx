import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Boxes,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/public";
import { formatDate, formatINR } from "@/lib/utils";
import {
  acknowledgeLowStockAlertAction,
  adjustStockAction,
  retryLowStockAlertEmailsAction,
  updateVariantInventorySettingsAction,
} from "../actions";

export const metadata = { title: "Inventory Management" };

type SearchParams = Promise<{
  tab?: string;
  q?: string;
  category?: string;
  status?: string;
  reason?: string;
  actor?: string;
  from?: string;
  to?: string;
  page?: string;
  saved?: string;
  error?: string;
}>;

type VariantRow = {
  id: string;
  product_id: string;
  sku: string;
  pack_label: string;
  stock_available: number;
  stock_reserved: number;
  low_stock_threshold: number;
  cost_paise: number | null;
  price_paise: number;
  active: boolean;
  products:
    | {
        id: string;
        slug: string;
        category_id: string | null;
        categories: { id: string; name: string } | Array<{ id: string; name: string }> | null;
        fragrances:
          | { english_name: string; hindi_name: string }
          | Array<{ english_name: string; hindi_name: string }>
          | null;
      }
    | Array<{
        id: string;
        slug: string;
        category_id: string | null;
        categories: { id: string; name: string } | Array<{ id: string; name: string }> | null;
        fragrances:
          | { english_name: string; hindi_name: string }
          | Array<{ english_name: string; hindi_name: string }>
          | null;
      }>
    | null;
};

type MovementRow = {
  id: string;
  variant_id: string;
  delta: number;
  reason: string;
  reference_type: string | null;
  reference_id: string | null;
  note: string | null;
  stock_before: number | null;
  stock_after: number;
  stock_reserved_before: number | null;
  stock_reserved_after: number | null;
  created_by: string | null;
  created_at: string;
  product_variants:
    | {
        sku: string;
        pack_label: string;
        products:
          | { fragrances: { english_name: string } | Array<{ english_name: string }> | null }
          | Array<{ fragrances: { english_name: string } | Array<{ english_name: string }> | null }>
          | null;
      }
    | Array<{
        sku: string;
        pack_label: string;
        products:
          | { fragrances: { english_name: string } | Array<{ english_name: string }> | null }
          | Array<{ fragrances: { english_name: string } | Array<{ english_name: string }> | null }>
          | null;
      }>
    | null;
};

type AlertRow = {
  id: string;
  variant_id: string;
  alert_type: "low_stock" | "out_of_stock";
  status: "active" | "acknowledged" | "resolved";
  sellable_at_trigger: number;
  threshold_at_trigger: number;
  email_status: string;
  last_error: string | null;
  triggered_at: string;
  acknowledged_at: string | null;
  product_variants:
    | {
        sku: string;
        pack_label: string;
        stock_available: number;
        stock_reserved: number;
        low_stock_threshold: number;
        products:
          | { fragrances: { english_name: string } | Array<{ english_name: string }> | null }
          | Array<{ fragrances: { english_name: string } | Array<{ english_name: string }> | null }>
          | null;
      }
    | Array<{
        sku: string;
        pack_label: string;
        stock_available: number;
        stock_reserved: number;
        low_stock_threshold: number;
        products:
          | { fragrances: { english_name: string } | Array<{ english_name: string }> | null }
          | Array<{ fragrances: { english_name: string } | Array<{ english_name: string }> | null }>
          | null;
      }>
    | null;
};

const TABS = ["stock", "movements", "reports"] as const;
const STOCK_FILTERS = ["all", "in_stock", "low_stock", "out_of_stock", "reserved"] as const;
const REASONS = [
  "all",
  "restock",
  "sale",
  "reservation",
  "reservation_release",
  "adjustment",
  "return",
  "damage",
  "correction",
] as const;

const VARIANTS_PER_PAGE = 10;
const MOVEMENTS_PER_PAGE = 20;

const savedMessages: Record<string, string> = {
  stock: "Stock adjusted and recorded in the immutable movement ledger.",
  settings: "Variant threshold and cost settings updated.",
  alert_acknowledged: "Low-stock alert acknowledged.",
  alerts_retried: "Pending/failed alert emails processed.",
  alerts_email_not_configured:
    "Alert state updated, but email delivery is not configured (RESEND_API_KEY / EMAIL_FROM / BUSINESS_NOTIFICATION_EMAIL missing).",
  return_restocked: "Returned item inspected and restocked.",
};

const errorMessages: Record<string, string> = {
  stock_below_reserved:
    "That adjustment would reduce physical stock below the quantity currently reserved by active orders.",
  reason_required: "An adjustment reason/note (at least 3 characters) is mandatory.",
  invalid_adjustment: "Enter a valid non-zero quantity or non-negative target stock.",
  invalid_settings: "Low-stock threshold must be 0 or greater.",
  invalid_cost: "Enter a valid non-negative purchase cost in rupees.",
  variant_not_found: "Variant not found.",
  stock_update_failed: "The stock adjustment could not be saved.",
};

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export default async function AdminInventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const context = await getCurrentProfile();
  if (!context?.isAdmin) return null;

  const admin = createAdminClient();
  const activeTab = TABS.includes((params.tab || "stock") as (typeof TABS)[number])
    ? ((params.tab || "stock") as (typeof TABS)[number])
    : "stock";
  const rawSearch = (params.q || "").trim();
  const searchLower = rawSearch.toLowerCase();
  const categoryFilter = (params.category || "all").trim();
  const stockFilter = STOCK_FILTERS.includes((params.status || "all") as (typeof STOCK_FILTERS)[number])
    ? (params.status as (typeof STOCK_FILTERS)[number])
    : "all";
  const reasonFilter = REASONS.includes((params.reason || "all") as (typeof REASONS)[number])
    ? (params.reason as (typeof REASONS)[number])
    : "all";
  const actorFilter = (params.actor || "all").trim();
  const fromDate = params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : "";
  const toDate = params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to) ? params.to : "";
  const page = Math.max(1, Number.parseInt(params.page || "1", 10) || 1);

  const [
    { data: variantsData },
    { data: categoriesData },
    { data: activeReservationsData },
    { data: alertsData },
    { data: staffRolesData },
  ] = await Promise.all([
    admin
      .from("product_variants")
      .select(
        `id, product_id, sku, pack_label, stock_available, stock_reserved, low_stock_threshold, cost_paise, price_paise, active,
         products!inner(id, slug, category_id, categories(id, name), fragrances(english_name, hindi_name))`,
      )
      .order("sku", { ascending: true }),
    admin.from("categories").select("id, name").order("name", { ascending: true }),
    admin.from("stock_reservations").select("quantity").eq("status", "active"),
    admin
      .from("low_stock_alerts")
      .select(
        `id, variant_id, alert_type, status, sellable_at_trigger, threshold_at_trigger, email_status, last_error, triggered_at, acknowledged_at,
         product_variants!inner(sku, pack_label, stock_available, stock_reserved, low_stock_threshold,
           products!inner(fragrances(english_name))
         )`,
      )
      .in("status", ["active", "acknowledged"])
      .order("triggered_at", { ascending: false }),
    admin.from("user_roles").select("user_id, role").in("role", ["admin", "staff"]),
  ]);

  const variants = ((variantsData ?? []) as unknown as VariantRow[]).map((variant) => {
    const product = first(variant.products);
    const fragrance = first(product?.fragrances);
    const category = first(product?.categories);
    const physical = Number(variant.stock_available);
    const reserved = Number(variant.stock_reserved);
    const sellable = Math.max(0, physical - reserved);
    const threshold = Number(variant.low_stock_threshold);
    const stockStatus: "out_of_stock" | "low_stock" | "in_stock" =
      sellable <= 0 ? "out_of_stock" : sellable <= threshold ? "low_stock" : "in_stock";

    return {
      ...variant,
      physical,
      reserved,
      sellable,
      threshold,
      stockStatus,
      productSlug: product?.slug || "",
      categoryId: product?.category_id || "",
      categoryName: category?.name || "Uncategorised",
      name: fragrance?.english_name || variant.sku,
      hindiName: fragrance?.hindi_name || "",
    };
  });

  const uniqueProductIds = new Set(variants.map((v) => v.product_id));
  const totalPhysical = variants.reduce((sum, v) => sum + v.physical, 0);
  const totalReserved = variants.reduce((sum, v) => sum + v.reserved, 0);
  const totalSellable = variants.reduce((sum, v) => sum + v.sellable, 0);
  const lowStockVariants = variants.filter((v) => v.active && v.stockStatus === "low_stock");
  const outOfStockVariants = variants.filter((v) => v.active && v.stockStatus === "out_of_stock");
  const variantsWithCost = variants.filter((v) => v.cost_paise !== null);
  const totalCostValuationPaise = variantsWithCost.reduce(
    (sum, v) => sum + Number(v.cost_paise ?? 0) * v.physical,
    0,
  );
  const activeReservationUnits = (activeReservationsData ?? []).reduce(
    (sum, r) => sum + Number(r.quantity ?? 0),
    0,
  );
  const reservationDrift = totalReserved - activeReservationUnits;

  // Filter variants for Stock tab
  const filteredVariants = variants.filter((v) => {
    if (categoryFilter !== "all" && v.categoryId !== categoryFilter) return false;
    if (stockFilter === "in_stock" && v.stockStatus !== "in_stock") return false;
    if (stockFilter === "low_stock" && v.stockStatus !== "low_stock") return false;
    if (stockFilter === "out_of_stock" && v.stockStatus !== "out_of_stock") return false;
    if (stockFilter === "reserved" && v.reserved <= 0) return false;
    if (searchLower) {
      const hay = `${v.name} ${v.hindiName} ${v.sku} ${v.pack_label}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  const variantTotalPages = Math.max(1, Math.ceil(filteredVariants.length / VARIANTS_PER_PAGE));
  const safeVariantPage = Math.min(page, variantTotalPages);
  const pagedVariants = filteredVariants.slice(
    (safeVariantPage - 1) * VARIANTS_PER_PAGE,
    safeVariantPage * VARIANTS_PER_PAGE,
  );

  // Movements & Reports query
  let movementsQuery = admin
    .from("inventory_movements")
    .select(
      `id, variant_id, delta, reason, reference_type, reference_id, note, stock_before, stock_after,
       stock_reserved_before, stock_reserved_after, created_by, created_at,
       product_variants!inner(sku, pack_label, products!inner(fragrances(english_name)))`,
      { count: "exact" },
    )
    .order("created_at", { ascending: false });

  if (reasonFilter !== "all") {
    movementsQuery = movementsQuery.eq("reason", reasonFilter);
  }
  if (actorFilter !== "all" && actorFilter !== "system") {
    movementsQuery = movementsQuery.eq("created_by", actorFilter);
  } else if (actorFilter === "system") {
    movementsQuery = movementsQuery.is("created_by", null);
  }
  if (fromDate) {
    movementsQuery = movementsQuery.gte("created_at", `${fromDate}T00:00:00.000Z`);
  }
  if (toDate) {
    movementsQuery = movementsQuery.lte("created_at", `${toDate}T23:59:59.999Z`);
  }

  const movementFrom = activeTab === "movements" ? (page - 1) * MOVEMENTS_PER_PAGE : 0;
  const movementTo =
    activeTab === "movements" ? movementFrom + MOVEMENTS_PER_PAGE - 1 : 499;

  const { data: movementsData, count: movementsCount } = await movementsQuery.range(
    movementFrom,
    movementTo,
  );

  const rawMovements = (movementsData ?? []) as unknown as MovementRow[];
  const filteredMovements =
    activeTab === "movements" && searchLower
      ? rawMovements.filter((m) => {
          const v = first(m.product_variants);
          const p = first(v?.products);
          const f = first(p?.fragrances);
          const hay = `${v?.sku || ""} ${f?.english_name || ""} ${m.note || ""}`.toLowerCase();
          return hay.includes(searchLower);
        })
      : rawMovements;

  const movementTotalPages = Math.max(
    1,
    Math.ceil((movementsCount ?? filteredMovements.length) / MOVEMENTS_PER_PAGE),
  );
  const safeMovementPage = Math.min(page, movementTotalPages);

  // Load staff profiles for actor display & filter
  const actorIds = [
    ...new Set([
      ...(staffRolesData ?? []).map((r) => r.user_id),
      ...rawMovements.map((m) => m.created_by).filter((id): id is string => Boolean(id)),
    ]),
  ];
  const { data: profilesData } = actorIds.length
    ? await admin.from("profiles").select("id, full_name, email").in("id", actorIds)
    : { data: [] };

  const actorMap = new Map<string, { name: string; email: string }>();
  for (const p of profilesData ?? []) {
    actorMap.set(p.id, {
      name: p.full_name || p.email || p.id.slice(0, 8),
      email: p.email || "",
    });
  }

  // Reports aggregation (over filtered date range)
  const reportMovements = rawMovements;
  const reportAdditions = reportMovements
    .filter((m) => m.delta > 0 && m.reason !== "reservation_release")
    .reduce((sum, m) => sum + m.delta, 0);
  const reportReductions = reportMovements
    .filter((m) => m.delta < 0 && m.reason !== "reservation")
    .reduce((sum, m) => sum + Math.abs(m.delta), 0);
  const reportReturns = reportMovements
    .filter((m) => m.reason === "return")
    .reduce((sum, m) => sum + m.delta, 0);
  const reportDamaged = reportMovements
    .filter((m) => m.reason === "damage")
    .reduce((sum, m) => sum + Math.abs(m.delta), 0);
  const reportCorrections = reportMovements
    .filter((m) => m.reason === "correction" || m.reason === "adjustment")
    .reduce((sum, m) => sum + m.delta, 0);

  const byAdminMap = new Map<
    string,
    { actorLabel: string; count: number; added: number; reduced: number }
  >();
  for (const m of reportMovements) {
    if (!m.created_by) continue;
    const info = actorMap.get(m.created_by);
    const label = info ? `${info.name}${info.email ? ` (${info.email})` : ""}` : m.created_by;
    const entry = byAdminMap.get(m.created_by) ?? {
      actorLabel: label,
      count: 0,
      added: 0,
      reduced: 0,
    };
    entry.count += 1;
    if (m.delta > 0) entry.added += m.delta;
    else entry.reduced += Math.abs(m.delta);
    byAdminMap.set(m.created_by, entry);
  }
  const changesByAdmin = [...byAdminMap.values()].sort((a, b) => b.count - a.count);

  const alerts = (alertsData ?? []) as unknown as AlertRow[];
  const hasUnsentAlerts = alerts.some(
    (a) => a.status === "active" && (a.email_status === "pending" || a.email_status === "failed"),
  );

  function buildUrl(overrides: Record<string, string | number | undefined>) {
    const sp = new URLSearchParams();
    const merged: Record<string, string> = {
      tab: activeTab,
      q: rawSearch,
      category: categoryFilter !== "all" ? categoryFilter : "",
      status: stockFilter !== "all" ? stockFilter : "",
      reason: reasonFilter !== "all" ? reasonFilter : "",
      actor: actorFilter !== "all" ? actorFilter : "",
      from: fromDate,
      to: toDate,
    };
    for (const [k, v] of Object.entries(overrides)) {
      merged[k] = v === undefined ? "" : String(v);
    }
    for (const [k, v] of Object.entries(merged)) {
      if (v) sp.set(k, v);
    }
    const qs = sp.toString();
    return qs ? `/admin/inventory?${qs}` : "/admin/inventory";
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Stock control & ledger</p>
          <h1 className="mt-1 font-display text-[clamp(2.2rem,4vw,3.1rem)] leading-none text-[#061322]">
            Inventory
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Available stock = Physical − Reserved. Every change is validated server-side and written to the immutable movement ledger.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c99a42]/40 bg-[#fff9ec] px-3 py-1 text-[0.7rem] font-medium text-[#5c5548]">
            <ShieldCheck size={14} className="text-[#2f6b4f]" /> Immutable ledger
          </span>
        </div>
      </div>

      {params.saved && (
        <p
          className="rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]"
          role="status"
        >
          {savedMessages[params.saved] || "Saved."}
        </p>
      )}
      {params.error && (
        <p
          className="rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/8 px-3 py-2.5 text-xs text-[#8f322b]"
          role="alert"
        >
          {errorMessages[params.error] || "The inventory action could not be completed."}
        </p>
      )}

      {/* KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat
          label="Products / Variants"
          value={`${uniqueProductIds.size} / ${variants.length}`}
        />
        <Stat label="Physical Stock" value={String(totalPhysical)} />
        <Stat
          label="Reserved Stock"
          value={String(totalReserved)}
          hint={
            reservationDrift !== 0
              ? `Drift: ${reservationDrift > 0 ? "+" : ""}${reservationDrift} vs active orders`
              : `${activeReservationUnits} in active orders`
          }
          warning={reservationDrift !== 0}
        />
        <Stat label="Available (Sellable)" value={String(totalSellable)} />
        <Stat
          label="Low / Out of Stock"
          value={`${lowStockVariants.length} / ${outOfStockVariants.length}`}
          warning={lowStockVariants.length > 0 || outOfStockVariants.length > 0}
        />
        <Stat
          label="Cost Valuation"
          value={variantsWithCost.length > 0 ? formatINR(totalCostValuationPaise) : "Not configured"}
          hint={
            variantsWithCost.length > 0
              ? `${variantsWithCost.length}/${variants.length} variants with cost`
              : "Add cost price per variant"
          }
        />
      </div>

      {/* Low-stock & Out-of-stock Alerts Panel */}
      {(alerts.length > 0 || lowStockVariants.length > 0 || outOfStockVariants.length > 0) && (
        <section className="rounded-xl border border-[#b98b43]/40 bg-[#f7ecd5] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#061322]">
              <Bell size={16} className="text-[#8b631f]" /> Stock Alerts (
              {alerts.length > 0 ? alerts.length : lowStockVariants.length + outOfStockVariants.length})
            </p>
            {hasUnsentAlerts && (
              <form action={retryLowStockAlertEmailsAction}>
                <button type="submit" className="btn-outline-dark !min-h-[32px] !px-3 !text-[0.68rem]">
                  <RefreshCw size={13} /> Send / Retry Alert Emails
                </button>
              </form>
            )}
          </div>
          {alerts.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {alerts.map((alert) => {
                const v = first(alert.product_variants);
                const p = first(v?.products);
                const f = first(p?.fragrances);
                const sellable = v
                  ? Math.max(0, Number(v.stock_available) - Number(v.stock_reserved))
                  : alert.sellable_at_trigger;
                return (
                  <li
                    key={alert.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#c99a42]/35 bg-[#fff9ec] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span
                        className={`badge mr-2 ${
                          alert.alert_type === "out_of_stock" ? "badge-danger" : "badge-gold"
                        }`}
                      >
                        {alert.alert_type === "out_of_stock" ? "Out of stock" : "Low stock"}
                      </span>
                      <span className="font-semibold text-[#061322]">
                        {f?.english_name || v?.sku || "Variant"}
                      </span>{" "}
                      <span className="text-[#6c6253]">
                        ({v?.sku} · {v?.pack_label}) · {sellable} available (threshold{" "}
                        {v?.low_stock_threshold ?? alert.threshold_at_trigger})
                      </span>
                      <span className="ml-2 text-[0.65rem] text-[#7b745f]">
                        Email: {alert.email_status.replaceAll("_", " ")}
                      </span>
                    </div>
                    {alert.status === "active" ? (
                      <form action={acknowledgeLowStockAlertAction}>
                        <input type="hidden" name="alertId" value={alert.id} />
                        <button
                          type="submit"
                          className="btn-outline-dark !min-h-[28px] !px-2.5 !text-[0.65rem]"
                        >
                          <CheckCircle2 size={12} /> Acknowledge
                        </button>
                      </form>
                    ) : (
                      <span className="text-[0.65rem] text-[#2f6b4f]">Acknowledged</span>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-2 flex flex-wrap gap-2">
              {[...outOfStockVariants, ...lowStockVariants].slice(0, 10).map((variant) => (
                <span
                  key={variant.id}
                  className="rounded-full border border-[#c99a42]/40 bg-[#fff9ec] px-3 py-1 text-[0.68rem] text-[#5c5548]"
                >
                  {variant.name} · {variant.pack_label} · {variant.sellable} left (threshold{" "}
                  {variant.threshold})
                </span>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#c99a42]/25 pb-3" role="tablist">
        <Link
          href={buildUrl({ tab: "stock", page: 1 })}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "stock"
              ? "!bg-[#061322] !text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548] hover:border-[#8b631f]"
          }`}
        >
          <Boxes size={14} /> Stock Levels ({variants.length})
        </Link>
        <Link
          href={buildUrl({ tab: "movements", page: 1 })}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "movements"
              ? "!bg-[#061322] !text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548] hover:border-[#8b631f]"
          }`}
        >
          <ClipboardList size={14} /> Movement History
        </Link>
        <Link
          href={buildUrl({ tab: "reports", page: 1 })}
          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition ${
            activeTab === "reports"
              ? "!bg-[#061322] !text-[#f7dfa4]"
              : "border border-[#c99a42]/35 bg-[#fff9ec] text-[#5c5548] hover:border-[#8b631f]"
          }`}
        >
          <BarChart3 size={14} /> Inventory Reports
        </Link>
      </div>

      {/* TAB 1: STOCK LEVELS */}
      {activeTab === "stock" && (
        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 sm:p-5">
          <form method="get" action="/admin/inventory" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <input type="hidden" name="tab" value="stock" />
            <div className="lg:col-span-2">
              <label htmlFor="inv-search" className="field-label">Search product or SKU</label>
              <div className="relative">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#7b745f]" />
                <input
                  id="inv-search"
                  name="q"
                  defaultValue={rawSearch}
                  placeholder="Product name or SKU..."
                  className="field !min-h-[38px] !pl-8"
                />
              </div>
            </div>
            <div>
              <label htmlFor="inv-category" className="field-label">Category</label>
              <select id="inv-category" name="category" defaultValue={categoryFilter} className="field !min-h-[38px]">
                <option value="all">All categories</option>
                {(categoriesData ?? []).map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inv-status" className="field-label">Stock status</label>
              <select id="inv-status" name="status" defaultValue={stockFilter} className="field !min-h-[38px]">
                <option value="all">All statuses</option>
                <option value="in_stock">In stock</option>
                <option value="low_stock">Low stock</option>
                <option value="out_of_stock">Out of stock</option>
                <option value="reserved">Has reserved units</option>
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-dark !min-h-[38px] flex-1 !text-[0.72rem]">
                Apply
              </button>
              <Link href="/admin/inventory" className="btn-outline-dark !min-h-[38px] !px-3 !text-[0.72rem]">
                Reset
              </Link>
            </div>
          </form>

          {pagedVariants.length === 0 ? (
            <p className="mt-6 text-sm text-[#5c5548]">No variants match your filters.</p>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="mt-4 hidden overflow-x-auto lg:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#b98b43]/25 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
                      <th className="px-3 py-2.5 font-semibold">Product & SKU</th>
                      <th className="px-3 py-2.5 font-semibold">Physical</th>
                      <th className="px-3 py-2.5 font-semibold">Reserved</th>
                      <th className="px-3 py-2.5 font-semibold">Available</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Adjust / Correct Stock</th>
                      <th className="px-3 py-2.5 font-semibold">Threshold & Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedVariants.map((variant) => (
                      <tr key={variant.id} className="border-b border-[#b98b43]/15 align-top last:border-0">
                        <td className="px-3 py-3">
                          <Link
                            href={`/admin/products/${variant.product_id}`}
                            className="font-semibold text-[#061322] hover:text-[#8b631f]"
                          >
                            {variant.name}
                          </Link>
                          <p className="text-[0.68rem] text-[#5c5548]">
                            {variant.pack_label} · {variant.categoryName}
                          </p>
                          <p className="font-mono text-[0.64rem] text-[#7b745f]">{variant.sku}</p>
                        </td>
                        <td className="px-3 py-3 text-xs font-medium text-[#061322]">{variant.physical}</td>
                        <td className="px-3 py-3 text-xs text-[#5c5548]">{variant.reserved}</td>
                        <td className="px-3 py-3 text-xs font-semibold text-[#061322]">{variant.sellable}</td>
                        <td className="px-3 py-3">
                          <span
                            className={`badge ${
                              variant.stockStatus === "out_of_stock"
                                ? "badge-danger"
                                : variant.stockStatus === "low_stock"
                                  ? "badge-gold"
                                  : "badge-success"
                            }`}
                          >
                            {variant.stockStatus === "out_of_stock"
                              ? "Out of stock"
                              : variant.stockStatus === "low_stock"
                                ? "Low stock"
                                : "In stock"}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <form action={adjustStockAction} className="flex flex-wrap items-center gap-1.5">
                            <input type="hidden" name="productId" value={variant.product_id} />
                            <input type="hidden" name="variantId" value={variant.id} />
                            <input type="hidden" name="returnTo" value="/admin/inventory" />
                            <select
                              name="mode"
                              defaultValue="delta"
                              aria-label="Adjustment mode"
                              className="field !min-h-[32px] !w-24 !px-2 !text-[0.68rem]"
                            >
                              <option value="delta">± Delta</option>
                              <option value="set">Set Total</option>
                            </select>
                            <select
                              name="reason"
                              defaultValue="restock"
                              aria-label="Adjustment reason type"
                              className="field !min-h-[32px] !w-28 !px-2 !text-[0.68rem]"
                            >
                              <option value="restock">Restock</option>
                              <option value="adjustment">Adjustment</option>
                              <option value="correction">Correction</option>
                              <option value="damage">Damage</option>
                              <option value="return">Return</option>
                            </select>
                            <input
                              name="delta"
                              type="number"
                              placeholder="±Qty"
                              className="field !min-h-[32px] !w-16 !px-2 !text-[0.68rem]"
                            />
                            <input
                              name="targetStock"
                              type="number"
                              min={0}
                              placeholder="Set"
                              className="field !min-h-[32px] !w-16 !px-2 !text-[0.68rem]"
                            />
                            <input
                              name="note"
                              required
                              minLength={3}
                              placeholder="Mandatory reason..."
                              className="field !min-h-[32px] !w-36 !px-2 !text-[0.68rem]"
                            />
                            <button type="submit" className="btn-dark !min-h-[32px] !px-3 !text-[0.66rem]">
                              Save
                            </button>
                          </form>
                        </td>
                        <td className="px-3 py-3">
                          <form action={updateVariantInventorySettingsAction} className="flex items-center gap-1.5">
                            <input type="hidden" name="variantId" value={variant.id} />
                            <input
                              name="lowStockThreshold"
                              type="number"
                              min={0}
                              defaultValue={variant.threshold}
                              aria-label="Low stock threshold"
                              className="field !min-h-[32px] !w-16 !px-2 !text-[0.68rem]"
                            />
                            <input
                              name="costRupees"
                              type="number"
                              step="0.01"
                              min={0}
                              defaultValue={
                                variant.cost_paise !== null ? (variant.cost_paise / 100).toFixed(2) : ""
                              }
                              placeholder="Cost ₹"
                              aria-label="Purchase cost in rupees"
                              className="field !min-h-[32px] !w-20 !px-2 !text-[0.68rem]"
                            />
                            <button type="submit" className="btn-outline-dark !min-h-[32px] !px-2.5 !text-[0.64rem]">
                              Update
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="mt-4 space-y-3 lg:hidden">
                {pagedVariants.map((variant) => (
                  <article
                    key={variant.id}
                    className="rounded-xl border border-[#c99a42]/30 bg-white/70 p-3.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/admin/products/${variant.product_id}`}
                          className="font-semibold text-[#061322] hover:text-[#8b631f]"
                        >
                          {variant.name}
                        </Link>
                        <p className="text-[0.68rem] text-[#5c5548]">
                          {variant.pack_label} · {variant.sku}
                        </p>
                      </div>
                      <span
                        className={`badge shrink-0 ${
                          variant.stockStatus === "out_of_stock"
                            ? "badge-danger"
                            : variant.stockStatus === "low_stock"
                              ? "badge-gold"
                              : "badge-success"
                        }`}
                      >
                        {variant.stockStatus === "out_of_stock"
                          ? "Out of stock"
                          : variant.stockStatus === "low_stock"
                            ? "Low stock"
                            : "In stock"}
                      </span>
                    </div>

                    <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#f7ecd5]/60 p-2 text-center">
                      <div>
                        <p className="text-[0.6rem] uppercase text-[#7b745f]">Physical</p>
                        <p className="font-semibold text-[#061322]">{variant.physical}</p>
                      </div>
                      <div>
                        <p className="text-[0.6rem] uppercase text-[#7b745f]">Reserved</p>
                        <p className="font-semibold text-[#061322]">{variant.reserved}</p>
                      </div>
                      <div>
                        <p className="text-[0.6rem] uppercase text-[#7b745f]">Available</p>
                        <p className="font-semibold text-[#061322]">{variant.sellable}</p>
                      </div>
                    </div>

                    <form action={adjustStockAction} className="mt-3 grid grid-cols-2 gap-2">
                      <input type="hidden" name="productId" value={variant.product_id} />
                      <input type="hidden" name="variantId" value={variant.id} />
                      <input type="hidden" name="returnTo" value="/admin/inventory" />
                      <select name="mode" defaultValue="delta" className="field !min-h-[34px] !text-[0.7rem]">
                        <option value="delta">± Delta</option>
                        <option value="set">Set Total</option>
                      </select>
                      <select name="reason" defaultValue="restock" className="field !min-h-[34px] !text-[0.7rem]">
                        <option value="restock">Restock</option>
                        <option value="adjustment">Adjustment</option>
                        <option value="correction">Correction</option>
                        <option value="damage">Damage</option>
                        <option value="return">Return</option>
                      </select>
                      <input
                        name="delta"
                        type="number"
                        placeholder="± Delta qty"
                        className="field !min-h-[34px] !text-[0.7rem]"
                      />
                      <input
                        name="targetStock"
                        type="number"
                        min={0}
                        placeholder="Or set total"
                        className="field !min-h-[34px] !text-[0.7rem]"
                      />
                      <input
                        name="note"
                        required
                        minLength={3}
                        placeholder="Mandatory reason..."
                        className="field col-span-2 !min-h-[34px] !text-[0.7rem]"
                      />
                      <button type="submit" className="btn-dark col-span-2 !min-h-[34px] !text-[0.7rem]">
                        Save Stock Adjustment
                      </button>
                    </form>

                    <form
                      action={updateVariantInventorySettingsAction}
                      className="mt-2.5 flex items-center gap-2 border-t border-[#b98b43]/20 pt-2.5"
                    >
                      <input type="hidden" name="variantId" value={variant.id} />
                      <input
                        name="lowStockThreshold"
                        type="number"
                        min={0}
                        defaultValue={variant.threshold}
                        placeholder="Threshold"
                        className="field !min-h-[32px] !w-20 !text-[0.7rem]"
                      />
                      <input
                        name="costRupees"
                        type="number"
                        step="0.01"
                        min={0}
                        defaultValue={
                          variant.cost_paise !== null ? (variant.cost_paise / 100).toFixed(2) : ""
                        }
                        placeholder="Cost ₹"
                        className="field !min-h-[32px] flex-1 !text-[0.7rem]"
                      />
                      <button type="submit" className="btn-outline-dark !min-h-[32px] !px-3 !text-[0.68rem]">
                        Settings
                      </button>
                    </form>
                  </article>
                ))}
              </div>

              <Pagination
                page={safeVariantPage}
                totalPages={variantTotalPages}
                buildHref={(p) => buildUrl({ page: p })}
              />
            </>
          )}
        </section>
      )}

      {/* TAB 2: MOVEMENT HISTORY */}
      {activeTab === "movements" && (
        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 sm:p-5">
          <form method="get" action="/admin/inventory" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input type="hidden" name="tab" value="movements" />
            <div>
              <label htmlFor="mov-q" className="field-label">Search SKU / note</label>
              <input id="mov-q" name="q" defaultValue={rawSearch} placeholder="SKU or note..." className="field !min-h-[38px]" />
            </div>
            <div>
              <label htmlFor="mov-reason" className="field-label">Reason</label>
              <select id="mov-reason" name="reason" defaultValue={reasonFilter} className="field !min-h-[38px]">
                {REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r === "all" ? "All reasons" : r.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="mov-actor" className="field-label">Performed by</label>
              <select id="mov-actor" name="actor" defaultValue={actorFilter} className="field !min-h-[38px]">
                <option value="all">All actors</option>
                <option value="system">System / Checkout</option>
                {[...actorMap.entries()].map(([id, info]) => (
                  <option key={id} value={id}>
                    {info.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="mov-from" className="field-label">From</label>
              <input id="mov-from" name="from" type="date" defaultValue={fromDate} className="field !min-h-[38px]" />
            </div>
            <div>
              <label htmlFor="mov-to" className="field-label">To</label>
              <input id="mov-to" name="to" type="date" defaultValue={toDate} className="field !min-h-[38px]" />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-dark !min-h-[38px] flex-1 !text-[0.72rem]">
                Filter
              </button>
              <Link href="/admin/inventory?tab=movements" className="btn-outline-dark !min-h-[38px] !px-3 !text-[0.72rem]">
                Reset
              </Link>
            </div>
          </form>

          {filteredMovements.length === 0 ? (
            <p className="mt-6 text-sm text-[#5c5548]">No inventory movements found for these filters.</p>
          ) : (
            <>
              <div className="mt-4 space-y-3 md:hidden">
                {filteredMovements.map((m) => {
                  const v = first(m.product_variants);
                  const p = first(v?.products);
                  const f = first(p?.fragrances);
                  const actor = m.created_by ? actorMap.get(m.created_by) : null;
                  return (
                    <article key={m.id} className="rounded-xl border border-[#c99a42]/25 bg-[#fdf6e8] p-3.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#061322]">{f?.english_name || v?.sku}</p>
                          <p className="truncate font-mono text-[0.65rem] text-[#7b745f]">
                            {v?.sku} · {v?.pack_label}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-sm font-semibold ${
                            m.delta > 0 ? "text-[#2f6b4f]" : "text-[#8b322b]"
                          }`}
                        >
                          {m.delta > 0 ? "+" : ""}
                          {m.delta}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="badge badge-gold">{m.reason.replaceAll("_", " ")}</span>
                        <span className="text-[#061322]">
                          Physical: {m.stock_before !== null ? `${m.stock_before} → ` : ""}{m.stock_after}
                          {m.stock_reserved_before !== null && m.stock_reserved_after !== null
                            ? ` · Res: ${m.stock_reserved_before} → ${m.stock_reserved_after}`
                            : ""}
                        </span>
                      </div>
                      {m.note && <p className="mt-1.5 text-[#5c5548]">{m.note}</p>}
                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#b98b43]/15 pt-1.5 text-[0.68rem] text-[#7b745f]">
                        <span>{actor ? actor.name : m.created_by ? m.created_by.slice(0, 8) : "System"}</span>
                        <span>{formatDate(m.created_at, true)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#b98b43]/25 text-[0.65rem] uppercase tracking-wider text-[#7b745f]">
                      <th className="px-3 py-2.5 font-semibold">Timestamp</th>
                      <th className="px-3 py-2.5 font-semibold">Product / SKU</th>
                      <th className="px-3 py-2.5 font-semibold">Reason</th>
                      <th className="px-3 py-2.5 font-semibold">Delta</th>
                      <th className="px-3 py-2.5 font-semibold">Physical</th>
                      <th className="px-3 py-2.5 font-semibold">Reserved</th>
                      <th className="px-3 py-2.5 font-semibold">Reason / Note</th>
                      <th className="px-3 py-2.5 font-semibold">Actor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMovements.map((m) => {
                      const v = first(m.product_variants);
                      const p = first(v?.products);
                      const f = first(p?.fragrances);
                      const actor = m.created_by ? actorMap.get(m.created_by) : null;
                      return (
                        <tr key={m.id} className="border-b border-[#b98b43]/12 last:border-0">
                          <td className="whitespace-nowrap px-3 py-2.5 text-[#5c5548]">
                            {formatDate(m.created_at, true)}
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-semibold text-[#061322]">{f?.english_name || v?.sku}</p>
                            <p className="font-mono text-[0.64rem] text-[#7b745f]">
                              {v?.sku} · {v?.pack_label}
                            </p>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="badge badge-gold">{m.reason.replaceAll("_", " ")}</span>
                          </td>
                          <td
                            className={`px-3 py-2.5 font-semibold ${
                              m.delta > 0 ? "text-[#2f6b4f]" : "text-[#8b322b]"
                            }`}
                          >
                            {m.delta > 0 ? "+" : ""}
                            {m.delta}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-[#061322]">
                            {m.stock_before !== null ? `${m.stock_before} → ` : ""}
                            {m.stock_after}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-[#5c5548]">
                            {m.stock_reserved_before !== null && m.stock_reserved_after !== null
                              ? `${m.stock_reserved_before} → ${m.stock_reserved_after}`
                              : "—"}
                          </td>
                          <td className="max-w-[260px] px-3 py-2.5 text-[#5c5548]">
                            {m.note || "—"}
                          </td>
                          <td className="px-3 py-2.5 text-[#5c5548]">
                            {actor ? actor.name : m.created_by ? m.created_by.slice(0, 8) : "System"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Pagination
                page={safeMovementPage}
                totalPages={movementTotalPages}
                buildHref={(p) => buildUrl({ tab: "movements", page: p })}
              />
            </>
          )}
        </section>
      )}

      {/* TAB 3: REPORTS */}
      {activeTab === "reports" && (
        <div className="space-y-4">
          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 sm:p-5">
            <form method="get" action="/admin/inventory" className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="tab" value="reports" />
              <div>
                <label htmlFor="rep-from" className="field-label">From date</label>
                <input id="rep-from" name="from" type="date" defaultValue={fromDate} className="field !min-h-[38px]" />
              </div>
              <div>
                <label htmlFor="rep-to" className="field-label">To date</label>
                <input id="rep-to" name="to" type="date" defaultValue={toDate} className="field !min-h-[38px]" />
              </div>
              <button type="submit" className="btn-dark !min-h-[38px] !text-[0.72rem]">
                Generate Report
              </button>
              <Link href="/admin/inventory?tab=reports" className="btn-outline-dark !min-h-[38px] !px-3 !text-[0.72rem]">
                Clear Dates
              </Link>
            </form>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <Stat label="Additions (+)" value={String(reportAdditions)} />
              <Stat label="Reductions (−)" value={String(reportReductions)} />
              <Stat label="Returned Restocked" value={String(reportReturns)} />
              <Stat label="Damaged / Written-off" value={String(reportDamaged)} warning={reportDamaged > 0} />
              <Stat label="Net Corrections" value={`${reportCorrections > 0 ? "+" : ""}${reportCorrections}`} />
              <Stat label="Currently Reserved" value={String(totalReserved)} />
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 sm:p-5">
              <h2 className="font-display text-xl text-[#061322]">Inventory Changes by Administrator</h2>
              {changesByAdmin.length === 0 ? (
                <p className="mt-2 text-xs text-[#5c5548]">No manual administrator changes in this date range.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#b98b43]/25 text-[0.65rem] uppercase text-[#7b745f]">
                        <th className="py-2 pr-3">Administrator</th>
                        <th className="py-2 px-3">Actions</th>
                        <th className="py-2 px-3">Added</th>
                        <th className="py-2 pl-3">Reduced</th>
                      </tr>
                    </thead>
                    <tbody>
                      {changesByAdmin.map((row) => (
                        <tr key={row.actorLabel} className="border-b border-[#b98b43]/12 last:border-0">
                          <td className="py-2 pr-3 font-medium text-[#061322]">{row.actorLabel}</td>
                          <td className="py-2 px-3">{row.count}</td>
                          <td className="py-2 px-3 text-[#2f6b4f]">+{row.added}</td>
                          <td className="py-2 pl-3 text-[#8b322b]">−{row.reduced}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 sm:p-5">
              <h2 className="font-display text-xl text-[#061322]">Cost-Based Inventory Valuation</h2>
              {variantsWithCost.length === 0 ? (
                <p className="mt-2 flex items-center gap-2 text-xs text-[#5c5548]">
                  <AlertTriangle size={15} className="text-[#8b631f]" />
                  No purchase cost prices are recorded yet. Selling prices are never treated as purchase cost.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#b98b43]/25 text-[0.65rem] uppercase text-[#7b745f]">
                        <th className="py-2 pr-3">SKU</th>
                        <th className="py-2 px-3">Physical</th>
                        <th className="py-2 px-3">Unit Cost</th>
                        <th className="py-2 pl-3">Valuation</th>
                      </tr>
                    </thead>
                    <tbody>
                      {variantsWithCost.map((v) => (
                        <tr key={v.id} className="border-b border-[#b98b43]/12 last:border-0">
                          <td className="py-2 pr-3 font-mono">{v.sku}</td>
                          <td className="py-2 px-3">{v.physical}</td>
                          <td className="py-2 px-3">{formatINR(Number(v.cost_paise ?? 0))}</td>
                          <td className="py-2 pl-3 font-semibold">
                            {formatINR(Number(v.cost_paise ?? 0) * v.physical)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  warning = false,
}: {
  label: string;
  value: string;
  hint?: string;
  warning?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        warning ? "border-[#a33a32]/30 bg-[#a33a32]/6" : "border-[#c99a42]/30 bg-[#fff9ec]"
      }`}
    >
      <p className="text-[0.66rem] uppercase tracking-wider text-[#7b745f]">{label}</p>
      <p className={`mt-1 font-display text-2xl ${warning ? "text-[#8b322b]" : "text-[#061322]"}`}>
        {value}
      </p>
      {hint && <p className="mt-1 text-[0.65rem] text-[#6c6253]">{hint}</p>}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  buildHref,
}: {
  page: number;
  totalPages: number;
  buildHref: (p: number) => string;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between border-t border-[#b98b43]/20 pt-3 text-xs text-[#5c5548]">
      <span>
        Page {page} of {totalPages}
      </span>
      <div className="flex gap-2">
        {page > 1 && (
          <Link href={buildHref(page - 1)} className="btn-outline-dark !min-h-[32px] !px-3 !text-[0.68rem]">
            Previous
          </Link>
        )}
        {page < totalPages && (
          <Link href={buildHref(page + 1)} className="btn-outline-dark !min-h-[32px] !px-3 !text-[0.68rem]">
            Next
          </Link>
        )}
      </div>
    </div>
  );
}
