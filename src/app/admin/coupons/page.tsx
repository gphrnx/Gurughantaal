import Link from "next/link";
import { redirect } from "next/navigation";
import { Pencil, Plus, TicketPercent } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";
import {
  deleteCouponAction,
  saveCouponAction,
  toggleCouponAction,
} from "../actions";

export const metadata = { title: "Coupons" };

type SearchParams = Promise<{ edit?: string; saved?: string; error?: string }>;

type Coupon = {
  id: string;
  code: string;
  description: string | null;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  minimum_order_paise: number;
  max_discount_paise: number | null;
  starts_at: string;
  expires_at: string | null;
  usage_limit: number | null;
  usage_count: number;
  per_customer_limit: number;
  applies_to_product_ids: string[] | null;
  applies_to_category_ids: string[] | null;
  active: boolean;
  created_at: string;
};

type ScopeProduct = {
  id: string;
  slug: string;
  status: string;
  fragrances: { english_name: string } | null;
};

type ScopeCategory = {
  id: string;
  name: string;
};

const errorMessages: Record<string, string> = {
  invalid_code: "Coupon codes must be 3–32 characters using A–Z, 0–9, underscore or hyphen.",
  code_taken: "That coupon code already exists.",
  invalid_discount: "Enter a percentage between 1 and 100, or a fixed amount above zero.",
  invalid_minimum: "The minimum order amount is invalid.",
  invalid_max_discount: "The maximum discount must be greater than zero, or blank.",
  invalid_dates: "The expiry date must be after the start date.",
  invalid_usage_limit: "The usage limit must be a positive number, or blank for unlimited.",
  save_failed: "The coupon could not be saved.",
  update_failed: "The coupon could not be updated.",
  in_use: "This coupon has redemptions and cannot be deleted. Deactivate it instead.",
  missing_coupon: "Choose a coupon first.",
};

export default async function AdminCouponsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const [supabase, context] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  if (!supabase || !context) return null;
  // Coupons are administrator-only. Staff reaching the URL directly are sent
  // back to the dashboard instead of seeing a read-only promotion screen.
  if (!context.isSuperAdmin) redirect("/admin");

  const [{ data }, { data: productsData }, { data: categoriesData }] = await Promise.all([
    supabase
      .from("coupons")
      .select(
        `id, code, description, discount_type, discount_value, minimum_order_paise,
         max_discount_paise, starts_at, expires_at, usage_limit, usage_count,
         per_customer_limit, applies_to_product_ids, applies_to_category_ids, active, created_at`,
      )
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("products")
      .select("id, slug, status, fragrances(english_name)")
      .neq("status", "archived")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("categories").select("id, name").order("name", { ascending: true }).limit(100),
  ]);

  const coupons = (data ?? []) as Coupon[];
  const scopeProducts = (productsData ?? []) as unknown as ScopeProduct[];
  const scopeCategories = (categoriesData ?? []) as ScopeCategory[];
  const editing = params.edit ? coupons.find((coupon) => coupon.id === params.edit) ?? null : null;

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Promotions</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Coupons
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Discount codes are validated server-side at checkout. Usage is counted against
          reservations and released when an order expires or is cancelled.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Coupon {params.saved === "created" ? "created" : params.saved === "deleted" ? "deleted" : "updated"}.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "The coupon change could not be saved."}
        </p>
      )}

      <form key={editing?.id ?? "new"} action={saveCouponAction} className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#f7ecd5] p-5">
          <input type="hidden" name="id" value={editing?.id ?? ""} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
              {editing ? <Pencil size={18} className="text-[#8b631f]" /> : <Plus size={18} className="text-[#8b631f]" />}
              {editing ? `Edit ${editing.code}` : "Create a coupon"}
            </h2>
            {editing && (
              <Link href="/admin/coupons" className="text-[0.7rem] font-semibold text-[#7a561d] hover:text-[#061322]">
                Cancel edit
              </Link>
            )}
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="coupon-code" className="field-label">Code</label>
              <input id="coupon-code" name="code" required defaultValue={editing?.code || ""} className="field !min-h-[42px] uppercase" placeholder="WELCOME10" />
            </div>
            <div>
              <label htmlFor="coupon-type" className="field-label">Type</label>
              <select id="coupon-type" name="discountType" defaultValue={editing?.discount_type || "percentage"} className="field !min-h-[42px]">
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </div>
            <div>
              <label htmlFor="coupon-value" className="field-label">Value (% or ₹)</label>
              <input
                id="coupon-value"
                name="discountValue"
                required
                type="number"
                step="0.01"
                min="0.01"
                defaultValue={
                  editing
                    ? editing.discount_type === "percentage"
                      ? (editing.discount_value / 100).toString()
                      : (editing.discount_value / 100).toFixed(2)
                    : ""
                }
                className="field !min-h-[42px]"
                placeholder="10"
              />
            </div>
            <div>
              <label htmlFor="coupon-minimum" className="field-label">Minimum order (₹)</label>
              <input id="coupon-minimum" name="minimumOrderRupees" type="number" step="0.01" min={0} defaultValue={((editing?.minimum_order_paise ?? 0) / 100).toFixed(2)} className="field !min-h-[42px]" />
            </div>
            <div>
              <label htmlFor="coupon-max" className="field-label">Max discount (₹)</label>
              <input
                id="coupon-max"
                name="maxDiscountRupees"
                type="number"
                step="0.01"
                min="0.01"
                defaultValue={editing?.max_discount_paise ? (editing.max_discount_paise / 100).toFixed(2) : ""}
                className="field !min-h-[42px]"
                placeholder="Optional"
              />
            </div>
            <div>
              <label htmlFor="coupon-starts" className="field-label">Starts</label>
              <input id="coupon-starts" name="startsAt" type="datetime-local" defaultValue={toLocalInput(editing?.starts_at)} className="field !min-h-[42px]" />
            </div>
            <div>
              <label htmlFor="coupon-expires" className="field-label">Expires</label>
              <input id="coupon-expires" name="expiresAt" type="datetime-local" defaultValue={toLocalInput(editing?.expires_at)} className="field !min-h-[42px]" />
            </div>
            <div>
              <label htmlFor="coupon-usage-limit" className="field-label">Total usage limit</label>
              <input id="coupon-usage-limit" name="usageLimit" type="number" min={1} defaultValue={editing?.usage_limit ?? ""} className="field !min-h-[42px]" placeholder="Unlimited" />
            </div>
            <div>
              <label htmlFor="coupon-per-customer" className="field-label">Per customer</label>
              <input id="coupon-per-customer" name="perCustomerLimit" type="number" min={1} defaultValue={editing?.per_customer_limit ?? 1} className="field !min-h-[42px]" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="coupon-description" className="field-label">Description (optional)</label>
              <input id="coupon-description" name="description" defaultValue={editing?.description || ""} className="field !min-h-[42px]" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="coupon-products" className="field-label">Eligible products (optional — leave unselected for store-wide)</label>
              <select
                id="coupon-products"
                name="appliesToProductIds"
                multiple
                size={4}
                defaultValue={editing?.applies_to_product_ids ?? []}
                className="field !min-h-[96px]"
              >
                {scopeProducts.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.fragrances?.english_name || product.slug} ({product.status})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="coupon-categories" className="field-label">Eligible categories (optional — leave unselected for store-wide)</label>
              <select
                id="coupon-categories"
                name="appliesToCategoryIds"
                multiple
                size={4}
                defaultValue={editing?.applies_to_category_ids ?? []}
                className="field !min-h-[96px]"
              >
                {scopeCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 pb-2 text-[0.75rem] text-[#5c5548]">
                <input type="checkbox" name="active" defaultChecked={editing?.active ?? true} className="h-4 w-4 accent-[#8b631f]" />
                Active
              </label>
              <button type="submit" className="btn-gold !min-h-[42px]">{editing ? "Save coupon" : "Create coupon"}</button>
            </div>
          </div>
          <p className="mt-2 text-[0.62rem] leading-4 text-[#857b6a]">
            Percentages are stored as basis points (10% → 1000). Fixed amounts are stored as paise.
          </p>
        </form>

      {coupons.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <TicketPercent size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No coupons yet</p>
          <p className="mt-1 text-sm text-[#5c5548]">Create a code above to offer a verified discount.</p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec]">
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#b98b43]/25 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Discount</th>
                <th className="px-4 py-3 font-semibold">Minimum</th>
                <th className="px-4 py-3 font-semibold">Usage</th>
                <th className="px-4 py-3 font-semibold">Window</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {coupons.map((coupon) => {
                const expired = coupon.expires_at ? new Date(coupon.expires_at) <= new Date() : false;
                return (
                  <tr key={coupon.id} className="border-b border-[#b98b43]/12 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold tracking-wide text-[#061322]">{coupon.code}</p>
                      {coupon.description && <p className="text-[0.66rem] text-[#7b745f]">{coupon.description}</p>}
                      {((coupon.applies_to_product_ids?.length ?? 0) > 0 || (coupon.applies_to_category_ids?.length ?? 0) > 0) && (
                        <p className="text-[0.62rem] text-[#8b631f]">
                          Scoped: {coupon.applies_to_product_ids?.length ?? 0} products, {coupon.applies_to_category_ids?.length ?? 0} categories
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[0.78rem] text-[#061322]">
                      {coupon.discount_type === "percentage"
                        ? `${coupon.discount_value / 100}%`
                        : formatINR(coupon.discount_value)}
                      {coupon.max_discount_paise ? (
                        <span className="block text-[0.62rem] text-[#7b745f]">
                          max {formatINR(coupon.max_discount_paise)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-[0.75rem] text-[#5c5548]">
                      {coupon.minimum_order_paise ? formatINR(coupon.minimum_order_paise) : "—"}
                    </td>
                    <td className="px-4 py-3 text-[0.75rem] text-[#5c5548]">
                      {coupon.usage_count}
                      {coupon.usage_limit ? ` / ${coupon.usage_limit}` : " used"}
                      <span className="block text-[0.62rem] text-[#7b745f]">
                        {coupon.per_customer_limit} per customer
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[0.68rem] text-[#7b745f]">
                      {formatDate(coupon.starts_at)}
                      <span className="block">
                        {coupon.expires_at ? `to ${formatDate(coupon.expires_at)}` : "no expiry"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${coupon.active && !expired ? "badge-success" : "badge-danger"}`}>
                        {expired ? "Expired" : coupon.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Link href={`/admin/coupons?edit=${coupon.id}`} className="text-[0.68rem] font-semibold text-[#7a561d] hover:text-[#061322]">
                            Edit
                          </Link>
                          <form action={toggleCouponAction}>
                            <input type="hidden" name="id" value={coupon.id} />
                            <input type="hidden" name="active" value={coupon.active ? "false" : "true"} />
                            <button type="submit" className="text-[0.68rem] font-semibold text-[#6f5a36] hover:text-[#061322]">
                              {coupon.active ? "Deactivate" : "Activate"}
                            </button>
                          </form>
                          <form action={deleteCouponAction}>
                            <input type="hidden" name="id" value={coupon.id} />
                            <ConfirmSubmitButton
                              confirmMessage={`Delete coupon "${coupon.code}"?`}
                              className="text-[0.68rem] font-semibold text-[#8b322b] hover:text-[#5f1f1a]"
                            >
                              Delete
                            </ConfirmSubmitButton>
                          </form>
                        </div>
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

function toLocalInput(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const map = new Map(parts.map((part) => [part.type, part.value]));
  return `${map.get("year")}-${map.get("month")}-${map.get("day")}T${map.get("hour")}:${map.get("minute")}`;
}
