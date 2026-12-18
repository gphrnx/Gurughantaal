import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Boxes, ExternalLink, ImagePlus, Save, Trash2 } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";
import {
  adjustStockAction,
  createVariantAction,
  deleteProductAction,
  deleteProductImageAction,
  moveProductImageAction,
  updateProductAction,
  updateVariantAction,
  uploadProductImageAction,
} from "../../actions";

export const metadata = { title: "Edit product" };

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
};

type Variant = {
  id: string;
  sku: string;
  pack_label: string;
  net_quantity: string | null;
  weight_grams: number | null;
  mrp_paise: number;
  price_paise: number;
  tax_rate_bps: number;
  stock_available: number;
  stock_reserved: number;
  low_stock_threshold: number;
  active: boolean;
  position: number;
};

type ProductRecord = {
  id: string;
  slug: string;
  category_id: string | null;
  short_description: string | null;
  description: string | null;
  product_type: string | null;
  status: string;
  featured: boolean;
  ingredients: string | null;
  fragrance_profile: string | null;
  how_to_use: string | null;
  safety_guidance: string | null;
  net_quantity: string | null;
  hsn_code: string | null;
  country_of_origin: string | null;
  manufacturer_name: string | null;
  manufacturer_address: string | null;
  packer_name: string | null;
  packer_address: string | null;
  consumer_care: string | null;
  seo_title: string | null;
  seo_description: string | null;
  updated_at: string;
  fragrances:
    | { english_name: string; hindi_name: string; image_url: string | null }
    | Array<{ english_name: string; hindi_name: string; image_url: string | null }>
    | null;
  product_images: Array<{ id: string; url: string; alt_text: string | null; position: number; storage_path: string | null }>;
  product_variants: Variant[];
};

type Category = { id: string; name: string; active: boolean };

export default async function AdminProductEditPage({ params, searchParams }: PageProps) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const { data } = await supabase
    .from("products")
    .select(
      `id, slug, category_id, short_description, description, product_type, status, featured, ingredients,
       fragrance_profile, how_to_use, safety_guidance, net_quantity, hsn_code, country_of_origin,
       manufacturer_name, manufacturer_address, packer_name, packer_address, consumer_care,
       seo_title, seo_description, updated_at,
       fragrances(english_name, hindi_name, image_url),
       product_images(id, url, alt_text, position, storage_path),
       product_variants(id, sku, pack_label, net_quantity, weight_grams, mrp_paise, price_paise,
         tax_rate_bps, stock_available, stock_reserved, low_stock_threshold, active, position)`,
    )
    .eq("id", id)
    .maybeSingle();

  if (!data) notFound();
  const product = data as unknown as ProductRecord;
  const { data: categoryData } = await supabase
    .from("categories")
    .select("id, name, active")
    .order("sort_order", { ascending: true });
  const categories = (categoryData ?? []) as Category[];
  const fragrance = Array.isArray(product.fragrances) ? product.fragrances[0] : product.fragrances;
  const variants = product.product_variants.toSorted((a, b) => a.position - b.position);
  const images = product.product_images.toSorted((a, b) => a.position - b.position);

  return (
    <div>
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
        <ArrowLeft size={14} /> Back to products
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">{fragrance?.hindi_name || "Product"}</p>
          <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.4rem)] leading-none text-[#061322]">
            {fragrance?.english_name || product.slug}
          </h1>
          <p className="mt-1 text-[0.72rem] text-[#7b745f]">
            {product.slug} · updated {formatDate(product.updated_at, true)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`badge ${product.status === "published" ? "badge-success" : product.status === "archived" ? "badge-danger" : "badge-gold"}`}>
            {product.status}
          </span>
          <Link href={`/products/${product.slug}`} target="_blank" className="btn-outline-dark !min-h-9 !px-3 !text-[0.7rem]">
            <ExternalLink size={13} /> View live
          </Link>
          <form action={deleteProductAction}>
            <input type="hidden" name="id" value={product.id} />
            <ConfirmSubmitButton
              confirmMessage={`Delete "${fragrance?.english_name || product.slug}" permanently? This cannot be undone.`}
              className="btn-outline-dark !min-h-9 !border-[#a33a32]/35 !px-3 !text-[0.7rem] !text-[#8b322b] hover:!bg-[#a33a32]/8"
            >
              <Trash2 size={13} /> Delete
            </ConfirmSubmitButton>
          </form>
        </div>
      </div>

      {query.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          {query.saved === "stock"
            ? "Stock adjusted and recorded in the inventory ledger."
            : query.saved === "created"
              ? "Draft product created. Configure stock and pricing, then publish."
              : query.saved === "variant_created"
                ? "Pack variant created. It starts inactive until you verify and enable it."
                : query.saved === "image"
                  ? "Image uploaded. Use the arrows to set the storefront order."
                  : query.saved === "image_deleted"
                    ? "Image removed."
                    : "Changes saved."}
        </p>
      )}
      {query.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {query.error === "price_above_mrp"
            ? "Selling price cannot be greater than MRP."
            : query.error === "stock_below_reserved"
              ? "Stock cannot fall below the quantity currently reserved by unpaid orders."
              : query.error === "not_publishable"
                ? "Publishing requires at least one active variant with a verified selling price above zero."
                : query.error === "invalid_price"
                  ? "Active variants need a selling price above zero."
                  : query.error === "sku_taken"
                  ? "That SKU is already used by another variant."
                  : query.error === "missing_variant_fields"
                    ? "Enter a SKU and pack label for the new variant."
                    : query.error === "image_type"
                      ? "Upload a JPEG, PNG, WebP or AVIF image."
                      : query.error === "image_too_large"
                        ? "Images must be 5 MB or smaller."
                        : "The change could not be saved. Check the values and try again."}
        </p>
      )}

      <div className="mt-5 grid gap-5 xl:grid-cols-[1fr_320px]">
        <form action={updateProductAction} className="space-y-5">
          <input type="hidden" name="id" value={product.id} />

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Identity &amp; publishing</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label htmlFor="english-name" className="field-label">Product name (English)</label>
                <input id="english-name" name="englishName" defaultValue={fragrance?.english_name || ""} maxLength={120} className="field" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="hindi-name" className="field-label">Hindi name (हिन्दी नाम)</label>
                <input id="hindi-name" name="hindiName" defaultValue={fragrance?.hindi_name || ""} maxLength={120} className="field" />
              </div>
              <div>
                <label htmlFor="product-status" className="field-label">Status</label>
                <select id="product-status" name="status" defaultValue={product.status} className="field">
                  <option value="draft">Draft</option>
                  <option value="published">Published</option>
                  <option value="archived">Archived</option>
                </select>
                <p className="mt-1 text-[0.62rem] leading-4 text-[#857b6a]">
                  Publishing requires at least one active variant with a verified price above zero.
                </p>
              </div>
              <div>
                <label htmlFor="product-type" className="field-label">Format</label>
                <select id="product-type" name="productType" defaultValue={product.product_type || ""} className="field">
                  <option value="">Not set</option>
                  <option value="agarbatti">SUGANDHI</option>
                  <option value="dhupbatti">DHOOPBATTI</option>
                </select>
              </div>
              <div>
                <label htmlFor="product-category" className="field-label">Category</label>
                <select id="product-category" name="categoryId" defaultValue={product.category_id || ""} className="field">
                  <option value="">Uncategorised</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}{category.active ? "" : " (inactive)"}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 self-end pb-2 text-[0.75rem] text-[#5c5548]">
                <input type="checkbox" name="featured" defaultChecked={product.featured} className="h-4 w-4 accent-[#8b631f]" />
                Featured product
              </label>
            </div>
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Description</h2>
            <div className="mt-3 space-y-3">
              <div>
                <label htmlFor="short-description" className="field-label">Short description</label>
                <textarea id="short-description" name="shortDescription" rows={2} defaultValue={product.short_description || ""} className="field resize-y" />
              </div>
              <div>
                <label htmlFor="description" className="field-label">Full description</label>
                <textarea id="description" name="description" rows={4} defaultValue={product.description || ""} className="field resize-y" />
              </div>
              <div>
                <label htmlFor="fragrance-profile" className="field-label">Fragrance profile</label>
                <input id="fragrance-profile" name="fragranceProfile" defaultValue={product.fragrance_profile || ""} className="field" />
              </div>
              <div>
                <label htmlFor="ingredients" className="field-label">Ingredients</label>
                <textarea id="ingredients" name="ingredients" rows={2} defaultValue={product.ingredients || ""} className="field resize-y" />
              </div>
              <div>
                <label htmlFor="how-to-use" className="field-label">How to use</label>
                <textarea id="how-to-use" name="howToUse" rows={2} defaultValue={product.how_to_use || ""} className="field resize-y" />
              </div>
              <div>
                <label htmlFor="safety-guidance" className="field-label">Safety guidance</label>
                <textarea id="safety-guidance" name="safetyGuidance" rows={2} defaultValue={product.safety_guidance || ""} className="field resize-y" />
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <h2 className="font-display text-2xl text-[#061322]">Packaging & compliance</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Net quantity" name="netQuantity" defaultValue={product.net_quantity || ""} />
              <Field label="HSN code" name="hsnCode" defaultValue={product.hsn_code || ""} />
              <Field label="Country of origin" name="countryOfOrigin" defaultValue={product.country_of_origin || ""} />
              <Field label="Manufacturer name" name="manufacturerName" defaultValue={product.manufacturer_name || ""} />
              <Field label="Manufacturer address" name="manufacturerAddress" defaultValue={product.manufacturer_address || ""} />
              <Field label="Packer name" name="packerName" defaultValue={product.packer_name || ""} />
              <Field label="Packer address" name="packerAddress" defaultValue={product.packer_address || ""} />
              <Field label="Consumer care" name="consumerCare" defaultValue={product.consumer_care || ""} />
              <Field label="SEO title" name="seoTitle" defaultValue={product.seo_title || ""} />
              <Field label="SEO description" name="seoDescription" defaultValue={product.seo_description || ""} />
            </div>
          </section>

          <button type="submit" className="btn-gold">
            <Save size={16} /> Save product
          </button>
        </form>

        <aside className="space-y-4">
          <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
            <h2 className="flex items-center gap-2 font-display text-xl text-[#061322]">
              <ImagePlus size={17} className="text-[#8b631f]" /> Images
            </h2>
            {images.length === 0 ? (
              <p className="mt-2 text-[0.72rem] leading-5 text-[#6b5f4c]">
                No catalogue images are attached. The storefront falls back to the fragrance
                illustration.
              </p>
            ) : (
              <ol className="mt-2 space-y-2">
                {images.map((image, index) => (
                  <li key={image.id} className="flex items-center gap-2 rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] p-2">
                    <span className="relative aspect-square w-14 shrink-0 overflow-hidden rounded-md border border-[#c99a42]/30 bg-[#f1dfbd]">
                      <Image src={image.url} alt={image.alt_text || ""} fill sizes="56px" className="object-cover" />
                    </span>
                    <span className="min-w-0 flex-1 text-[0.62rem] leading-4 text-[#6b5f4c]">
                      <span className="block truncate font-semibold text-[#061322]">
                        {index === 0 ? "Primary image" : `Image ${index + 1}`}
                      </span>
                      <span className="block truncate">{image.alt_text || "No alt text"}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <form action={moveProductImageAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <input type="hidden" name="imageId" value={image.id} />
                        <input type="hidden" name="direction" value="up" />
                        <button type="submit" disabled={index === 0} aria-label="Move image up" className="grid h-7 w-7 place-items-center rounded border border-[#c99a42]/30 disabled:opacity-30">
                          <ArrowUp size={12} />
                        </button>
                      </form>
                      <form action={moveProductImageAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <input type="hidden" name="imageId" value={image.id} />
                        <input type="hidden" name="direction" value="down" />
                        <button type="submit" disabled={index === images.length - 1} aria-label="Move image down" className="grid h-7 w-7 place-items-center rounded border border-[#c99a42]/30 disabled:opacity-30">
                          <ArrowDown size={12} />
                        </button>
                      </form>
                      <form action={deleteProductImageAction}>
                        <input type="hidden" name="productId" value={product.id} />
                        <input type="hidden" name="imageId" value={image.id} />
                        <ConfirmSubmitButton
                          confirmMessage="Remove this product image from the catalogue?"
                          ariaLabel="Delete image"
                          className="grid h-7 w-7 place-items-center rounded border border-[#a33a32]/25 text-[#8b322b]"
                        >
                          <Trash2 size={12} />
                        </ConfirmSubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <form action={uploadProductImageAction} className="mt-3 space-y-2 border-t border-[#b98b43]/20 pt-3">
              <input type="hidden" name="productId" value={product.id} />
              <div>
                <label htmlFor="product-image" className="field-label">Upload image</label>
                <input id="product-image" name="image" type="file" accept="image/jpeg,image/png,image/webp,image/avif" required className="field !min-h-[38px] !py-1.5 text-[0.7rem]" />
              </div>
              <div>
                <label htmlFor="image-alt" className="field-label">Alt text</label>
                <input id="image-alt" name="altText" className="field !min-h-[38px]" placeholder="Describe the product image" />
              </div>
              <button type="submit" className="btn-outline-dark w-full !min-h-9 !text-[0.68rem]">
                Upload image
              </button>
              <p className="text-[0.6rem] leading-4 text-[#857b6a]">
                JPEG, PNG, WebP or AVIF up to 5 MB. The first image is used on listing cards.
              </p>
            </form>
          </section>

          <section className="rounded-xl border border-[#c99a42]/30 bg-[#f7ecd5] p-4 text-[0.7rem] leading-5 text-[#6b5f4c]">
            <p className="flex items-center gap-2 font-semibold text-[#061322]">
              <Boxes size={15} className="text-[#8b631f]" /> Inventory rule
            </p>
            <p className="mt-1.5">
              Stock cannot be reduced below the quantity reserved by unpaid orders. Every manual
              adjustment writes to the inventory ledger.
            </p>
          </section>
        </aside>
      </div>

      <section className="mt-6 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <h2 className="font-display text-2xl text-[#061322]">Pack variants</h2>
        <p className="mt-1 text-[0.72rem] text-[#7b745f]">
          Prices are entered in rupees and stored as integer paise. MRP must be at least the
          selling price.
        </p>
        <div className="mt-4 space-y-4">
          {variants.length === 0 && (
            <p className="rounded-lg border border-dashed border-[#c99a42]/40 p-4 text-sm text-[#5c5548]">
              No variants exist. Add variants through the seed or database before publishing.
            </p>
          )}
          {variants.map((variant) => {
            const sellable = Math.max(0, variant.stock_available - variant.stock_reserved);
            return (
              <article key={variant.id} className="rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#061322]">{variant.pack_label}</p>
                    <p className="text-[0.66rem] text-[#7b745f]">
                      {variant.sku} · {sellable} sellable · {formatINR(variant.price_paise)}
                    </p>
                  </div>
                  <span className={`badge ${variant.active ? "badge-success" : "badge-danger"}`}>
                    {variant.active ? "Active" : "Inactive"}
                  </span>
                </div>

                <form action={updateVariantAction} className="mt-3 grid gap-2 sm:grid-cols-4">
                  <input type="hidden" name="productId" value={product.id} />
                  <input type="hidden" name="id" value={variant.id} />
                  <Field idPrefix={variant.id} label="SKU" name="sku" defaultValue={variant.sku} />
                  <Field idPrefix={variant.id} label="Pack label" name="packLabel" defaultValue={variant.pack_label} />
                  <Field idPrefix={variant.id} label="Net quantity" name="netQuantity" defaultValue={variant.net_quantity || ""} />
                  <Field idPrefix={variant.id} label="Weight (g)" name="weightGrams" type="number" defaultValue={String(variant.weight_grams ?? "")} />
                  <Field idPrefix={variant.id} label="GST rate (bps)" name="taxRateBps" type="number" defaultValue={String(variant.tax_rate_bps)} />
                  <Field idPrefix={variant.id} label="MRP (₹)" name="mrpRupees" type="number" step="0.01" defaultValue={(variant.mrp_paise / 100).toFixed(2)} />
                  <Field idPrefix={variant.id} label="Selling price (₹)" name="priceRupees" type="number" step="0.01" defaultValue={(variant.price_paise / 100).toFixed(2)} />
                  <Field idPrefix={variant.id} label="Low-stock threshold" name="lowStockThreshold" type="number" defaultValue={String(variant.low_stock_threshold)} />
                  <label className="flex items-center gap-2 self-end pb-2 text-[0.72rem] text-[#5c5548]">
                    <input type="checkbox" name="active" defaultChecked={variant.active} className="h-4 w-4 accent-[#8b631f]" />
                    Active
                  </label>
                  <div className="sm:col-span-4">
                    <button type="submit" className="btn-outline-dark !min-h-9 !text-[0.7rem]">Save variant</button>
                  </div>
                </form>

                <form action={adjustStockAction} className="mt-3 flex flex-wrap items-end gap-2 border-t border-[#b98b43]/20 pt-3">
                  <input type="hidden" name="productId" value={product.id} />
                  <input type="hidden" name="variantId" value={variant.id} />
                  <div className="w-24">
                    <label htmlFor={`delta-${variant.id}`} className="field-label">Adjust by</label>
                    <input id={`delta-${variant.id}`} name="delta" type="number" required className="field !min-h-[38px]" placeholder="±25" />
                  </div>
                  <div className="w-36">
                    <label htmlFor={`reason-${variant.id}`} className="field-label">Type</label>
                    <select id={`reason-${variant.id}`} name="reason" defaultValue="restock" className="field !min-h-[38px]">
                      <option value="restock">Restock</option>
                      <option value="adjustment">Adjustment</option>
                      <option value="correction">Correction</option>
                      <option value="damage">Damage / Expired</option>
                      <option value="return">Return Restock</option>
                    </select>
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <label htmlFor={`note-${variant.id}`} className="field-label">Reason / note *</label>
                    <input id={`note-${variant.id}`} name="note" required minLength={3} className="field !min-h-[38px]" placeholder="Supplier delivery, stock count…" />
                  </div>
                  <button type="submit" className="btn-dark !min-h-[38px] !text-[0.7rem]">Adjust stock</button>
                </form>
              </article>
            );
          })}
        </div>

        <details className="mt-4 rounded-lg border border-[#c99a42]/30 bg-[#f7ecd5] p-4">
          <summary className="cursor-pointer text-sm font-semibold text-[#061322]">
            Add another pack variant
          </summary>
          <form action={createVariantAction} className="mt-3 grid gap-2 sm:grid-cols-4">
            <input type="hidden" name="productId" value={product.id} />
            <Field idPrefix="new" label="SKU" name="sku" defaultValue="" />
            <Field idPrefix="new" label="Pack label" name="packLabel" defaultValue="" />
            <Field idPrefix="new" label="Net quantity" name="netQuantity" defaultValue="" />
            <Field idPrefix="new" label="Weight (g)" name="weightGrams" type="number" defaultValue="" />
            <Field idPrefix="new" label="MRP (₹)" name="mrpRupees" type="number" step="0.01" defaultValue="0.00" />
            <Field idPrefix="new" label="Selling price (₹)" name="priceRupees" type="number" step="0.01" defaultValue="0.00" />
            <Field idPrefix="new" label="GST rate (bps)" name="taxRateBps" type="number" defaultValue="1200" />
            <Field idPrefix="new" label="Low-stock threshold" name="lowStockThreshold" type="number" defaultValue="5" />
            <label className="flex items-center gap-2 self-end pb-2 text-[0.72rem] text-[#5c5548]">
              <input type="checkbox" name="active" className="h-4 w-4 accent-[#8b631f]" />
              Active immediately
            </label>
            <div className="sm:col-span-3">
              <button type="submit" className="btn-outline-dark !min-h-9 !text-[0.7rem]">
                Create variant
              </button>
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">
                Leave inactive until the pack is priced, stocked and verified.
              </p>
            </div>
          </form>
        </details>
      </section>
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  step,
  idPrefix = "field",
}: {
  label: string;
  name: string;
  defaultValue: string;
  type?: string;
  step?: string;
  idPrefix?: string;
}) {
  const id = `${idPrefix}-${name}`;
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input
        id={id}
        name={name}
        type={type}
        step={step}
        defaultValue={defaultValue}
        className="field !min-h-[40px]"
      />
    </div>
  );
}
