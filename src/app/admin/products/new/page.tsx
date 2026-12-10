import Link from "next/link";
import { ArrowLeft, PackagePlus } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { createProductAction } from "../../actions";

export const metadata = { title: "New product" };

type SearchParams = Promise<{ error?: string }>;

const errorMessages: Record<string, string> = {
  missing_fragrance: "Choose the fragrance this product belongs to.",
  invalid_slug: "The URL slug must use lowercase letters, numbers and hyphens.",
  slug_taken: "That product slug is already in use.",
  invalid_variant: "Enter a SKU, pack label and valid MRP/price. Price cannot exceed MRP.",
  sku_taken: "That SKU is already in use.",
  variant_create_failed: "The first pack variant could not be created.",
  create_failed: "The product could not be created.",
};

type Fragrance = { id: string; english_name: string; hindi_name: string };
type Category = { id: string; name: string };

export default async function AdminNewProductPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const [{ data: fragranceData }, { data: categoryData }] = await Promise.all([
    supabase
      .from("fragrances")
      .select("id, english_name, hindi_name")
      .order("sort_order", { ascending: true }),
    supabase.from("categories").select("id, name").order("sort_order", { ascending: true }),
  ]);

  const fragrances = (fragranceData ?? []) as Fragrance[];
  const categories = (categoryData ?? []) as Category[];

  return (
    <div>
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
        <ArrowLeft size={14} /> Back to products
      </Link>
      <div className="mt-3">
        <p className="eyebrow text-[#8b631f]">Catalogue</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          New product
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Products are created as drafts with an inactive first pack. Configure prices, stock and
          images before publishing.
        </p>
      </div>

      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "The product could not be created."}
        </p>
      )}

      <form action={createProductAction} className="mt-5 space-y-5">
        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
            <PackagePlus size={19} className="text-[#8b631f]" /> Product identity
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="fragrance" className="field-label">Fragrance</label>
              <select id="fragrance" name="fragranceId" required className="field" defaultValue="">
                <option value="" disabled>Select a fragrance</option>
                {fragrances.map((fragrance) => (
                  <option key={fragrance.id} value={fragrance.id}>
                    {fragrance.english_name} · {fragrance.hindi_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="category" className="field-label">Category (optional)</label>
              <select id="category" name="categoryId" className="field" defaultValue="">
                <option value="">Uncategorised</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="slug" className="field-label">URL slug</label>
              <input id="slug" name="slug" required className="field" placeholder="kasturi-agarbatti" />
            </div>
            <div>
              <label htmlFor="product-type" className="field-label">Format</label>
              <select id="product-type" name="productType" className="field" defaultValue="">
                <option value="">Not set</option>
                <option value="agarbatti">Agarbatti</option>
                <option value="dhupbatti">Dhupbatti</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="short-description" className="field-label">Short description</label>
              <textarea id="short-description" name="shortDescription" rows={2} className="field resize-y" />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="font-display text-2xl text-[#061322]">First pack variant</h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            The variant starts inactive with zero stock. Activate it only after the price, GST
            rate and received stock are verified.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="sku" className="field-label">SKU</label>
              <input id="sku" name="sku" required className="field uppercase" placeholder="VQ-KAS-50G" />
            </div>
            <div>
              <label htmlFor="pack-label" className="field-label">Pack label</label>
              <input id="pack-label" name="packLabel" required className="field" placeholder="50 g" />
            </div>
            <div>
              <label htmlFor="tax-rate" className="field-label">GST rate (basis points)</label>
              <input id="tax-rate" name="taxRateBps" type="number" min={0} max={5000} defaultValue={1200} className="field" />
            </div>
            <div>
              <label htmlFor="mrp" className="field-label">MRP (₹)</label>
              <input id="mrp" name="mrpRupees" type="number" min={0} step="0.01" required className="field" placeholder="0.00" />
            </div>
            <div>
              <label htmlFor="price" className="field-label">Selling price (₹)</label>
              <input id="price" name="priceRupees" type="number" min={0} step="0.01" required className="field" placeholder="0.00" />
            </div>
          </div>
        </section>

        <button type="submit" className="btn-gold">Create draft product</button>
      </form>
    </div>
  );
}
