import Link from "next/link";
import { ArrowLeft, Layers, Save } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { bulkConfigureProductsAction } from "../../actions";

export const metadata = { title: "Bulk configure products" };

type SearchParams = Promise<{ saved?: string; error?: string; skipped?: string }>;

type BulkProductRow = {
  id: string;
  slug: string;
  status: string;
  featured: boolean;
  product_type: string | null;
  category_id: string | null;
  fragrances:
    | { english_name: string; hindi_name: string }
    | Array<{ english_name: string; hindi_name: string }>
    | null;
  product_variants: Array<{
    id: string;
    sku: string;
    pack_label: string;
    mrp_paise: number;
    price_paise: number;
    tax_rate_bps: number;
    stock_available: number;
    active: boolean;
    position: number;
  }>;
};

type Category = { id: string; name: string };

const errorMessages: Record<string, string> = {
  missing_products: "No products were submitted.",
  sku_taken: "One of the SKUs is already used by another variant.",
  stock_below_reserved: "Stock cannot be reduced below reserved order quantities.",
  bulk_save_failed: "Some changes could not be saved. Verify prices (selling price ≤ MRP) and SKUs.",
};

export default async function AdminBulkProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const [{ data: productsData }, { data: categoriesData }] = await Promise.all([
    supabase
      .from("products")
      .select(
        `id, slug, status, featured, product_type, category_id,
         fragrances(english_name, hindi_name),
         product_variants(id, sku, pack_label, mrp_paise, price_paise, tax_rate_bps, stock_available, active, position)`,
      )
      .order("slug", { ascending: true })
      .limit(200),
    supabase.from("categories").select("id, name").order("sort_order", { ascending: true }),
  ]);

  const products = (productsData ?? []) as unknown as BulkProductRow[];
  const categories = (categoriesData ?? []) as Category[];

  return (
    <div>
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
        <ArrowLeft size={14} /> Back to products
      </Link>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Catalogue</p>
          <h1 className="mt-1 flex items-center gap-2 font-display text-[clamp(2.1rem,3.8vw,3rem)] leading-none text-[#061322]">
            <Layers size={26} className="text-[#8b631f]" /> Bulk product configuration
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Configure format, category, primary variant (SKU, pack size, MRP, selling price, GST),
            stock, and publication status for all {products.length} products in one place.
          </p>
        </div>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          {params.saved === "partial"
            ? `Saved all products. ${params.skipped || "Some"} product(s) stayed in draft because they need an active variant with selling price > ₹0 before publishing.`
            : "All product configurations saved."}
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "Could not save bulk configuration."}
        </p>
      )}

      <form action={bulkConfigureProductsAction} className="mt-5">
        <div className="overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec]">
          <table className="w-full min-w-[1260px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#b98b43]/25 text-[0.65rem] uppercase tracking-wider text-[#7b745f]">
                <th className="px-3 py-3 font-semibold">Product</th>
                <th className="px-2 py-3 font-semibold">Format</th>
                <th className="px-2 py-3 font-semibold">Category</th>
                <th className="px-2 py-3 font-semibold">SKU</th>
                <th className="px-2 py-3 font-semibold">Pack size</th>
                <th className="px-2 py-3 font-semibold">MRP (₹)</th>
                <th className="px-2 py-3 font-semibold">Price (₹)</th>
                <th className="px-2 py-3 font-semibold">GST (bps)</th>
                <th className="px-2 py-3 font-semibold">Stock</th>
                <th className="px-2 py-3 font-semibold text-center">Active</th>
                <th className="px-2 py-3 font-semibold text-center">Featured</th>
                <th className="px-3 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const fragrance = Array.isArray(product.fragrances)
                  ? product.fragrances[0]
                  : product.fragrances;
                const primaryVariant = [...(product.product_variants ?? [])].sort(
                  (a, b) => a.position - b.position,
                )[0];
                const defaultSku = primaryVariant?.sku ?? `VSD-${product.slug.toUpperCase().slice(0, 14)}-50G`;
                return (
                  <tr key={product.id} className="border-b border-[#b98b43]/15 last:border-0">
                    <td className="px-3 py-2.5">
                      <input type="hidden" name="productId" value={product.id} />
                      <input type="hidden" name={`variantId_${product.id}`} value={primaryVariant?.id ?? ""} />
                      <Link
                        href={`/admin/products/${product.id}`}
                        className="font-semibold text-[#061322] hover:text-[#8b631f]"
                      >
                        {fragrance?.english_name || product.slug}
                      </Link>
                      <p className="text-[0.65rem] text-[#7b745f]">{product.slug}</p>
                    </td>
                    <td className="px-2 py-2.5">
                      <select
                        name={`productType_${product.id}`}
                        defaultValue={product.product_type || ""}
                        aria-label={`Format for ${product.slug}`}
                        className="field !min-h-[34px] !px-2 !text-xs"
                      >
                        <option value="">Not set</option>
                        <option value="agarbatti">Agarbatti</option>
                        <option value="dhupbatti">Dhupbatti</option>
                      </select>
                    </td>
                    <td className="px-2 py-2.5">
                      <select
                        name={`categoryId_${product.id}`}
                        defaultValue={product.category_id || ""}
                        aria-label={`Category for ${product.slug}`}
                        className="field !min-h-[34px] !px-2 !text-xs"
                      >
                        <option value="">Uncategorised</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`sku_${product.id}`}
                        defaultValue={primaryVariant?.sku ?? ""}
                        placeholder={defaultSku}
                        aria-label={`SKU for ${product.slug}`}
                        className="field !min-h-[34px] !w-36 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`packLabel_${product.id}`}
                        defaultValue={primaryVariant?.pack_label ?? ""}
                        placeholder="50g Pack"
                        aria-label={`Pack size for ${product.slug}`}
                        className="field !min-h-[34px] !w-28 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`mrpRupees_${product.id}`}
                        type="number"
                        step="0.01"
                        defaultValue={primaryVariant ? (primaryVariant.mrp_paise / 100).toFixed(2) : ""}
                        placeholder="199.00"
                        aria-label={`MRP for ${product.slug}`}
                        className="field !min-h-[34px] !w-24 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`priceRupees_${product.id}`}
                        type="number"
                        step="0.01"
                        defaultValue={primaryVariant ? (primaryVariant.price_paise / 100).toFixed(2) : ""}
                        placeholder="149.00"
                        aria-label={`Selling price for ${product.slug}`}
                        className="field !min-h-[34px] !w-24 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`taxRateBps_${product.id}`}
                        type="number"
                        defaultValue={primaryVariant ? String(primaryVariant.tax_rate_bps) : "1200"}
                        aria-label={`GST rate bps for ${product.slug}`}
                        className="field !min-h-[34px] !w-20 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5">
                      <input
                        name={`stock_${product.id}`}
                        type="number"
                        min={0}
                        defaultValue={primaryVariant ? String(primaryVariant.stock_available) : ""}
                        placeholder="25"
                        aria-label={`Stock for ${product.slug}`}
                        className="field !min-h-[34px] !w-20 !px-2 !text-xs"
                      />
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <input
                        type="checkbox"
                        name={`variantActive_${product.id}`}
                        defaultChecked={primaryVariant?.active ?? true}
                        aria-label={`Variant active for ${product.slug}`}
                        className="h-4 w-4 accent-[#8b631f]"
                      />
                    </td>
                    <td className="px-2 py-2.5 text-center">
                      <input
                        type="checkbox"
                        name={`featured_${product.id}`}
                        defaultChecked={product.featured}
                        aria-label={`Featured for ${product.slug}`}
                        className="h-4 w-4 accent-[#8b631f]"
                      />
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        name={`status_${product.id}`}
                        defaultValue={product.status}
                        aria-label={`Status for ${product.slug}`}
                        className="field !min-h-[34px] !px-2 !text-xs"
                      >
                        <option value="draft">Draft</option>
                        <option value="published">Published</option>
                        <option value="archived">Archived</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[#6c6253]">
            Rows without a SKU/price remain as drafts. Additional pack sizes can be added on each product&apos;s edit page.
          </p>
          <button type="submit" className="btn-gold">
            <Save size={16} /> Save all products
          </button>
        </div>
      </form>
    </div>
  );
}
