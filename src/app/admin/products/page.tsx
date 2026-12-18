import Link from "next/link";
import { Eye, Pencil, Plus, Search, ShoppingBag, Trash2 } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";
import { deleteProductAction, setProductStatusAction, toggleFeaturedAction } from "../actions";

export const metadata = { title: "Products" };

type SearchParams = Promise<{ q?: string; status?: string; saved?: string; error?: string }>;

type AdminProduct = {
  id: string;
  slug: string;
  status: string;
  featured: boolean;
  product_type: string | null;
  updated_at: string;
  fragrances:
    | { english_name: string; hindi_name: string; image_url: string | null }
    | Array<{ english_name: string; hindi_name: string; image_url: string | null }>
    | null;
  product_variants: Array<{
    price_paise: number;
    stock_available: number;
    stock_reserved: number;
    active: boolean;
  }>;
};

const statusStyles: Record<string, string> = {
  published: "badge-success",
  draft: "badge-gold",
  archived: "badge-danger",
};

export default async function AdminProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("products")
    .select(
      `id, slug, status, featured, product_type, updated_at,
       fragrances(english_name, hindi_name, image_url),
       product_variants(price_paise, stock_available, stock_reserved, active)`,
    )
    .order("updated_at", { ascending: false })
    .limit(200);

  const query = (params.q || "").trim().toLowerCase();
  const statusFilter = params.status || "all";

  const products = ((data ?? []) as unknown as AdminProduct[]).filter((product) => {
    const fragrance = Array.isArray(product.fragrances)
      ? product.fragrances[0]
      : product.fragrances;
    const matchesQuery =
      !query ||
      product.slug.includes(query) ||
      fragrance?.english_name.toLowerCase().includes(query) ||
      fragrance?.hindi_name.includes(query);
    const matchesStatus = statusFilter === "all" || product.status === statusFilter;
    return matchesQuery && matchesStatus;
  });

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Catalogue</p>
          <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
            Products
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Publish only products with verified prices, pack sizes and stock.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/products/bulk" className="btn-outline-dark">
            Bulk configure all
          </Link>
          <Link href="/admin/products/new" className="btn-gold">
            <Plus size={15} /> New product
          </Link>
        </div>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          {params.saved === "deleted" ? "Product deleted." : "Product updated."}
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error === "not_publishable"
            ? "This product needs at least one active variant with a verified price above zero before it can be published."
            : params.error === "in_use"
              ? "This product has existing orders or reservations and cannot be deleted. Archive or unpublish it instead."
              : params.error === "has_inventory_history"
                ? "This product has stock movement history and cannot be deleted. Archive or unpublish it instead."
                : params.error === "delete_failed"
                  ? "The product could not be deleted. Please try again."
                  : params.error === "missing_product"
                    ? "Product not found."
                    : "The product could not be updated. Please try again."}
        </p>
      )}

      <form className="mt-5 flex flex-wrap items-end gap-2" method="get">
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label htmlFor="product-search" className="field-label">Search</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input
              id="product-search"
              name="q"
              defaultValue={params.q || ""}
              placeholder="Name or slug"
              className="field !min-h-[42px] !pl-9"
            />
          </div>
        </div>
        <div>
          <label htmlFor="product-status" className="field-label">Status</label>
          <select id="product-status" name="status" defaultValue={statusFilter} className="field !min-h-[42px]">
            <option value="all">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <button type="submit" className="btn-outline-dark">Apply</button>
      </form>

      {products.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <ShoppingBag size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No matching products</p>
          <p className="mt-1 text-sm text-[#5c5548]">
            Add products through the Supabase seed or your catalogue import before publishing.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 space-y-3 md:hidden">
            {products.map((product) => {
              const fragrance = Array.isArray(product.fragrances)
                ? product.fragrances[0]
                : product.fragrances;
              const activeVariants = product.product_variants.filter((variant) => variant.active);
              const prices = activeVariants.map((variant) => Number(variant.price_paise)).filter((price) => price > 0);
              const stock = activeVariants.reduce(
                (sum, variant) =>
                  sum + Math.max(0, Number(variant.stock_available) - Number(variant.stock_reserved)),
                0,
              );
              return (
                <article key={product.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#061322]">{fragrance?.english_name || product.slug}</p>
                      <p className="truncate text-[0.7rem] text-[#7b745f]">
                        {fragrance?.hindi_name} · {product.product_type || "format pending"}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className={`badge ${statusStyles[product.status] || "badge-gold"}`}>
                        {product.status}
                      </span>
                      {product.featured && <span className="badge badge-dark">Featured</span>}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5548]">
                    <span>{activeVariants.length} active · {stock} sellable</span>
                    <span className="font-semibold text-[#061322]">
                      {prices.length ? formatINR(Math.min(...prices)) : "—"}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[#b98b43]/18 pt-2.5">
                    <Link href={`/admin/products/${product.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-[#7a561d]">
                      <Pencil size={13} /> Edit
                    </Link>
                    <Link href={`/products/${product.slug}`} target="_blank" className="inline-flex items-center gap-1 text-xs font-semibold text-[#6f5a36]">
                      <Eye size={13} /> View
                    </Link>
                    <form action={toggleFeaturedAction}>
                      <input type="hidden" name="id" value={product.id} />
                      <input type="hidden" name="featured" value={product.featured ? "false" : "true"} />
                      <button type="submit" className="text-xs font-semibold text-[#6f5a36]">
                        {product.featured ? "Unfeature" : "Feature"}
                      </button>
                    </form>
                    <form action={setProductStatusAction}>
                      <input type="hidden" name="id" value={product.id} />
                      <input type="hidden" name="status" value={product.status === "published" ? "draft" : "published"} />
                      <button type="submit" className="text-xs font-semibold text-[#8b631f]">
                        {product.status === "published" ? "Unpublish" : "Publish"}
                      </button>
                    </form>
                    <form action={deleteProductAction} className="ml-auto">
                      <input type="hidden" name="id" value={product.id} />
                      <ConfirmSubmitButton
                        confirmMessage={`Delete "${fragrance?.english_name || product.slug}" permanently? This cannot be undone.`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#8b322b] hover:text-[#5f1f1a]"
                      >
                        <Trash2 size={13} /> Delete
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-4 hidden overflow-x-auto rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] md:block">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#b98b43]/25 text-[0.66rem] uppercase tracking-wider text-[#7b745f]">
                <th className="px-4 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Variants</th>
                <th className="px-4 py-3 font-semibold">From</th>
                <th className="px-4 py-3 font-semibold">Updated</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const fragrance = Array.isArray(product.fragrances)
                  ? product.fragrances[0]
                  : product.fragrances;
                const activeVariants = product.product_variants.filter((variant) => variant.active);
                const prices = activeVariants.map((variant) => Number(variant.price_paise)).filter((price) => price > 0);
                const stock = activeVariants.reduce(
                  (sum, variant) =>
                    sum + Math.max(0, Number(variant.stock_available) - Number(variant.stock_reserved)),
                  0,
                );
                return (
                  <tr key={product.id} className="border-b border-[#b98b43]/12 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#061322]">{fragrance?.english_name || product.slug}</p>
                      <p className="text-[0.68rem] text-[#7b745f]">
                        {fragrance?.hindi_name} · {product.product_type || "format pending"} · {product.slug}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${statusStyles[product.status] || "badge-gold"}`}>
                        {product.status}
                      </span>
                      {product.featured && <span className="badge badge-dark ml-1">Featured</span>}
                    </td>
                    <td className="px-4 py-3 text-[0.75rem] text-[#5c5548]">
                      {activeVariants.length} active
                      <span className="block text-[0.66rem] text-[#857b6a]">{stock} sellable units</span>
                    </td>
                    <td className="px-4 py-3 text-[0.75rem] font-medium text-[#061322]">
                      {prices.length ? formatINR(Math.min(...prices)) : "—"}
                    </td>
                    <td className="px-4 py-3 text-[0.7rem] text-[#7b745f]">{formatDate(product.updated_at)}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Link
                          href={`/products/${product.slug}`}
                          target="_blank"
                          className="inline-flex items-center gap-1 text-[0.68rem] font-semibold text-[#6f5a36] hover:text-[#061322]"
                        >
                          <Eye size={13} /> View
                        </Link>
                        <Link
                          href={`/admin/products/${product.id}`}
                          className="inline-flex items-center gap-1 text-[0.68rem] font-semibold text-[#7a561d] hover:text-[#061322]"
                        >
                          <Pencil size={13} /> Edit
                        </Link>
                        <form action={toggleFeaturedAction}>
                          <input type="hidden" name="id" value={product.id} />
                          <input type="hidden" name="featured" value={product.featured ? "false" : "true"} />
                          <button type="submit" className="text-[0.68rem] font-semibold text-[#6f5a36] hover:text-[#061322]">
                            {product.featured ? "Unfeature" : "Feature"}
                          </button>
                        </form>
                        <form action={setProductStatusAction}>
                          <input type="hidden" name="id" value={product.id} />
                          <input type="hidden" name="status" value={product.status === "published" ? "draft" : "published"} />
                          <button type="submit" className="text-[0.68rem] font-semibold text-[#8b631f] hover:text-[#061322]">
                            {product.status === "published" ? "Unpublish" : "Publish"}
                          </button>
                        </form>
                        <form action={deleteProductAction}>
                          <input type="hidden" name="id" value={product.id} />
                          <ConfirmSubmitButton
                            confirmMessage={`Delete "${fragrance?.english_name || product.slug}" permanently? This cannot be undone.`}
                            className="inline-flex items-center gap-1 text-[0.68rem] font-semibold text-[#8b322b] hover:text-[#5f1f1a]"
                          >
                            <Trash2 size={13} /> Delete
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
        </>
      )}
    </div>
  );
}
