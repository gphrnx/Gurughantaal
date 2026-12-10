import Link from "next/link";
import { Boxes, TriangleAlert } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import { adjustStockAction } from "../actions";

export const metadata = { title: "Inventory" };

type SearchParams = Promise<{ saved?: string; error?: string }>;

type VariantRow = {
  id: string;
  product_id: string;
  sku: string;
  pack_label: string;
  stock_available: number;
  stock_reserved: number;
  low_stock_threshold: number;
  active: boolean;
  products:
    | {
        slug: string;
        fragrances:
          | { english_name: string; hindi_name: string }
          | Array<{ english_name: string; hindi_name: string }>
          | null;
      }
    | Array<{
        slug: string;
        fragrances:
          | { english_name: string; hindi_name: string }
          | Array<{ english_name: string; hindi_name: string }>
          | null;
      }>
    | null;
};

export default async function AdminInventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const [{ data }, { data: movements }] = await Promise.all([
    supabase
      .from("product_variants")
      .select(
        `id, product_id, sku, pack_label, stock_available, stock_reserved, low_stock_threshold, active,
         products(slug, fragrances(english_name, hindi_name))`,
      )
      .order("stock_available", { ascending: true })
      .limit(200),
    supabase
      .from("inventory_movements")
      .select("id, delta, reason, note, stock_after, created_at, product_variants(sku, pack_label)")
      .order("created_at", { ascending: false })
      .limit(15),
  ]);

  const variants = ((data ?? []) as unknown as VariantRow[]).map((variant) => {
    const product = Array.isArray(variant.products) ? variant.products[0] : variant.products;
    const fragrance = Array.isArray(product?.fragrances) ? product?.fragrances[0] : product?.fragrances;
    return {
      ...variant,
      productSlug: product?.slug || "",
      name: fragrance?.english_name || variant.sku,
      hindiName: fragrance?.hindi_name || "",
      sellable: Math.max(0, Number(variant.stock_available) - Number(variant.stock_reserved)),
    };
  });

  const lowStock = variants.filter(
    (variant) => variant.active && variant.sellable <= Number(variant.low_stock_threshold),
  );

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Stock control</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Inventory
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Sellable stock is available minus reserved. Adjustments are written to the ledger.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Stock adjusted.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error === "stock_below_reserved"
            ? "That adjustment would reduce stock below the quantity reserved by unpaid orders."
            : "The stock adjustment could not be saved."}
        </p>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Variants tracked" value={String(variants.length)} />
        <Stat label="Low stock" value={String(lowStock.length)} warning={lowStock.length > 0} />
        <Stat
          label="Sellable units"
          value={String(variants.reduce((sum, variant) => sum + variant.sellable, 0))}
        />
      </div>

      {lowStock.length > 0 && (
        <div className="mt-4 rounded-xl border border-[#b98b43]/40 bg-[#f7ecd5] p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-[#061322]">
            <TriangleAlert size={17} className="text-[#8b631f]" /> Needs attention
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {lowStock.slice(0, 8).map((variant) => (
              <li key={variant.id} className="rounded-full border border-[#c99a42]/40 bg-[#fff9ec] px-3 py-1 text-[0.68rem] text-[#5c5548]">
                {variant.name} · {variant.pack_label} · {variant.sellable}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
          <Boxes size={19} className="text-[#8b631f]" /> Variants
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#b98b43]/25 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
                <th className="px-3 py-2.5 font-semibold">Product</th>
                <th className="px-3 py-2.5 font-semibold">Pack</th>
                <th className="px-3 py-2.5 font-semibold">Available</th>
                <th className="px-3 py-2.5 font-semibold">Reserved</th>
                <th className="px-3 py-2.5 font-semibold">Sellable</th>
                <th className="px-3 py-2.5 font-semibold">Adjust</th>
              </tr>
            </thead>
            <tbody>
              {variants.map((variant) => (
                <tr key={variant.id} className="border-b border-[#b98b43]/12 last:border-0">
                  <td className="px-3 py-3">
                    <Link href={`/admin/products/${variant.product_id}`} className="font-semibold text-[#061322] hover:text-[#8b631f]">
                      {variant.name}
                    </Link>
                    <p className="text-[0.64rem] text-[#7b745f]">{variant.sku}</p>
                  </td>
                  <td className="px-3 py-3 text-[0.72rem] text-[#5c5548]">{variant.pack_label}</td>
                  <td className="px-3 py-3 text-[0.75rem]">{variant.stock_available}</td>
                  <td className="px-3 py-3 text-[0.75rem]">{variant.stock_reserved}</td>
                  <td className="px-3 py-3">
                    <span className={`badge ${variant.sellable <= variant.low_stock_threshold ? "badge-danger" : "badge-success"}`}>
                      {variant.sellable}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <form action={adjustStockAction} className="flex items-center gap-1.5">
                      <input type="hidden" name="productId" value={variant.product_id} />
                      <input type="hidden" name="variantId" value={variant.id} />
                      <input type="hidden" name="returnTo" value="/admin/inventory" />
                      <input name="delta" type="number" required placeholder="±" className="field !min-h-[34px] !w-20 !px-2 !text-[0.72rem]" />
                      <input name="note" placeholder="Note" className="field !min-h-[34px] !w-32 !px-2 !text-[0.72rem]" />
                      <button type="submit" className="btn-dark !min-h-[34px] !px-3 !text-[0.66rem]">Save</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-4 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <h2 className="font-display text-2xl text-[#061322]">Recent movements</h2>
        {(movements ?? []).length === 0 ? (
          <p className="mt-2 text-sm text-[#5c5548]">No inventory movements recorded yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#b98b43]/18">
            {(movements ?? []).map((movement) => {
              const variant = Array.isArray(movement.product_variants)
                ? movement.product_variants[0]
                : movement.product_variants;
              return (
                <li key={movement.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[0.72rem]">
                  <div>
                    <p className="font-semibold text-[#061322]">
                      {variant?.sku || "Variant"} · {movement.reason.replaceAll("_", " ")}
                    </p>
                    <p className="text-[#7b745f]">
                      {movement.note || "No note"} · {formatDate(movement.created_at, true)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`font-semibold ${movement.delta > 0 ? "text-[#2f6b4f]" : "text-[#8b322b]"}`}>
                      {movement.delta > 0 ? "+" : ""}{movement.delta}
                    </p>
                    <p className="text-[#7b745f]">Stock after: {movement.stock_after}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, warning = false }: { label: string; value: string; warning?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${warning ? "border-[#a33a32]/30 bg-[#a33a32]/6" : "border-[#c99a42]/30 bg-[#fff9ec]"}`}>
      <p className="text-[0.66rem] uppercase tracking-wider text-[#7b745f]">{label}</p>
      <p className={`mt-1 font-display text-3xl ${warning ? "text-[#8b322b]" : "text-[#061322]"}`}>{value}</p>
    </div>
  );
}
