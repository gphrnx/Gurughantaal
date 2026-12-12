import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Flame, Info, Leaf, ShieldAlert, Truck } from "lucide-react";
import { OrnamentDivider } from "@/components/brand/ornaments";
import { ProductCard } from "@/components/catalogue/fragrance-card";
import { ProductGallery } from "@/components/catalogue/product-gallery";
import { ProductPurchasePanel } from "@/components/catalogue/product-purchase-panel";
import { WishlistButton } from "@/components/catalogue/wishlist-button";
import { Reveal } from "@/components/ui/reveal";
import { getFragranceCatalogue, getProductBySlug } from "@/lib/catalogue";
import { getCurrentUser } from "@/lib/supabase/auth";
import { productTypeLabels } from "@/lib/site";
import { absoluteUrl, safeJsonLd } from "@/lib/utils";

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return { title: "Product not found" };
  const title = product.seoTitle || `${product.englishName} — ${product.hindiName}`;
  const description =
    product.seoDescription ||
    product.shortDescription ||
    `Explore ${product.englishName} from the Vasudhaiva agarbatti and dhupbatti collection.`;
  return {
    title,
    description,
    alternates: { canonical: `/products/${product.slug}` },
    robots: product.isPreview ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: `${product.englishName} | Vasudhaiva`,
      description,
      url: `/products/${product.slug}`,
      images: [{ url: product.image, alt: `${product.englishName} incense` }],
      type: "website",
    },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();
  const user = await getCurrentUser();

  const catalogue = await getFragranceCatalogue();
  const currentFragrance = catalogue.find((fragrance) => fragrance.slug === product.fragranceSlug);
  const siblingProducts = (currentFragrance?.products ?? []).filter(
    (entry) => entry.variants.length > 0,
  );
  const related = catalogue
    .filter((fragrance) => fragrance.slug !== product.fragranceSlug)
    .flatMap((fragrance) => fragrance.products.slice(0, 1))
    .slice(0, 4);

  const firstVariant = product.variants[0];
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.englishName,
    alternateName: product.hindiName,
    description: product.description || product.shortDescription,
    image: [absoluteUrl(product.image)],
    brand: { "@type": "Brand", name: "Vasudhaiva" },
    category: product.categoryName || "Incense",
  };
  if (firstVariant && !product.isPreview) {
    jsonLd.offers = {
      "@type": "Offer",
      priceCurrency: "INR",
      price: (firstVariant.pricePaise / 100).toFixed(2),
      availability:
        firstVariant.availableStock > 0
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      url: absoluteUrl(`/products/${product.slug}`),
      seller: { "@type": "Organization", name: "Vasudhaiva" },
    };
  }

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
      { "@type": "ListItem", position: 2, name: "Our Fragrances", item: absoluteUrl("/fragrances") },
      {
        "@type": "ListItem",
        position: 3,
        name: product.englishName,
        item: absoluteUrl(`/products/${product.slug}`),
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />

      <section className="border-b border-[#c99a42]/22 bg-[#f8eed9]">
        <div className="container-page py-4">
          <nav aria-label="Breadcrumb">
            <ol className="flex flex-wrap items-center gap-1.5 text-[0.72rem] text-[#756b5b]">
              <li>
                <Link href="/" className="hover:text-[#061322]">
                  Home
                </Link>
              </li>
              <li aria-hidden="true">
                <ChevronRight size={12} />
              </li>
              <li>
                <Link href="/fragrances" className="hover:text-[#061322]">
                  Our Fragrances
                </Link>
              </li>
              <li aria-hidden="true">
                <ChevronRight size={12} />
              </li>
              <li aria-current="page" className="font-medium text-[#061322]">
                {product.englishName}
              </li>
            </ol>
          </nav>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#fbf3e2] py-8 sm:py-12">
        <div className="container-page">
          <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:gap-12">
            <div className="lg:sticky lg:top-[120px] lg:self-start">
              <ProductGallery images={product.images} productName={product.englishName} isPreview={product.isPreview} />
            </div>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                {product.productType && (
                  <span className="badge badge-gold">{productTypeLabels[product.productType]}</span>
                )}
                {product.categoryName && <span className="badge badge-gold">{product.categoryName}</span>}
                <span className="badge badge-dark !border-[#8b631f]/25 !bg-[#8b631f]/8 !text-[#6f4d1e]">
                  Vasudhaiva collection
                </span>
              </div>
              <p className="mt-4 font-hindi text-lg text-[#7a571e]">{product.hindiName}</p>
              <h1 className="mt-1 font-display text-[clamp(2.8rem,5vw,4.6rem)] font-medium leading-[0.95] tracking-[-0.025em] text-[#061322]">
                {product.englishName}
              </h1>
              <OrnamentDivider tone="dark" className="mt-4 max-w-[320px]" />
              <p className="mt-4 text-[0.95rem] leading-7 text-[#5c5548]">{product.shortDescription}</p>

              {siblingProducts.length > 1 && (
                <div className="mt-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#5c5548]">
                    Available formats
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {siblingProducts.map((sibling) => {
                      const active = sibling.slug === product.slug;
                      return (
                        <Link
                          key={sibling.id}
                          href={`/products/${sibling.slug}`}
                          aria-current={active ? "page" : undefined}
                          className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
                            active
                              ? "border-[#8b631f] bg-[#061322] text-[#f7dfa4]"
                              : "border-[#c99a42]/40 bg-[#fffaf0] text-[#061322] hover:border-[#8b631f]"
                          }`}
                        >
                          {sibling.productType ? productTypeLabels[sibling.productType] : sibling.slug}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}

              <ProductPurchasePanel product={product} />
              {!product.isPreview && (
                <div className="mt-3">
                  <WishlistButton
                    productId={product.id}
                    authenticated={Boolean(user)}
                    initialInWishlist={false}
                  />
                </div>
              )}

              <div className="mt-6 border-t border-[#c99a42]/25 pt-5">
                <div className="grid gap-3 text-[0.78rem] text-[#5c5548] sm:grid-cols-3">
                  <div className="flex items-start gap-2">
                    <Flame size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
                    <span>{product.productType ? productTypeLabels[product.productType] : "Format being finalised"}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Leaf size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
                    <span>{product.categoryName || "Fragrance family being finalised"}</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <Truck size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
                    <span>Shipping calculated at checkout</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-[#f8eed9] py-10 sm:py-14">
        <div className="container-page grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-6">
            <Reveal>
              <div className="rounded-2xl border border-[#c99a42]/30 bg-[#fffaf0] p-6">
                <p className="eyebrow text-[#8b631f]">The fragrance</p>
                <h2 className="mt-1 font-display text-3xl text-[#061322]">A considered ritual</h2>
                <div className="mt-3 space-y-3 text-sm leading-7 text-[#5c5548]">
                  <p>{product.description || product.shortDescription}</p>
                  <p>
                    {product.fragranceProfile
                      ? product.fragranceProfile
                      : "Detailed fragrance notes and composition will be published once verified by the brand."}
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delay={0.05}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-[#c99a42]/25 bg-[#fffaf0] p-5">
                  <div className="flex items-center gap-2 text-[#8b631f]">
                    <Flame size={18} />
                    <h2 className="font-display text-2xl text-[#061322]">How to use</h2>
                  </div>
                  <p className="mt-2 text-[0.82rem] leading-6 text-[#5c5548]">
                    {product.howToUse ||
                      "Place securely in a heat-resistant holder, light the tip and extinguish any flame. Burn in a well-ventilated space, away from flammable materials."}
                  </p>
                </div>
                <div className="rounded-xl border border-[#c99a42]/25 bg-[#fffaf0] p-5">
                  <div className="flex items-center gap-2 text-[#a05a2d]">
                    <ShieldAlert size={18} />
                    <h2 className="font-display text-2xl text-[#061322]">Safety first</h2>
                  </div>
                  <p className="mt-2 text-[0.82rem] leading-6 text-[#5c5548]">
                    Always burn incense in a ventilated space, keep away from flammable
                    materials, children and pets, and never leave burning incense unattended.
                  </p>
                </div>
              </div>
            </Reveal>

            <Reveal delay={0.08}>
              <div className="rounded-2xl border border-[#c99a42]/30 bg-[#fffaf0] p-6">
                <div className="flex items-center gap-2 text-[#8b631f]">
                  <Truck size={18} />
                  <h2 className="font-display text-2xl text-[#061322]">Shipping &amp; returns</h2>
                </div>
                <p className="mt-2 text-[0.82rem] leading-6 text-[#5c5548]">
                  Delivery charges and the applicable estimated delivery window are shown
                  before payment. Return eligibility depends on the product and order status;
                  please review our{" "}
                  <Link href="/policies/shipping" className="link-gold">
                    shipping policy
                  </Link>{" "}
                  and{" "}
                  <Link href="/policies/returns" className="link-gold">
                    return &amp; refund policy
                  </Link>
                  .
                </p>
              </div>
            </Reveal>
          </div>

          <aside>
            <div className="rounded-2xl border border-[#c99a42]/30 bg-[#fffaf0] p-6">
              <p className="eyebrow text-[#8b631f]">Product information</p>
              <h2 className="mt-1 font-display text-2xl text-[#061322]">At a glance</h2>
              <dl className="mt-4 divide-y divide-[#c99a42]/18 text-[0.8rem]">
                <DetailRow label="Fragrance" value={product.englishName} />
                <DetailRow label="Hindi name" value={product.hindiName} valueClassName="font-hindi" />
                <DetailRow
                  label="Format"
                  value={
                    product.productType
                      ? productTypeLabels[product.productType]
                      : product.isPreview
                        ? "Collection preview"
                        : "Format pending"
                  }
                />
                <DetailRow
                  label="Pack size"
                  value={firstVariant?.packLabel || "To be announced"}
                />
                <DetailRow
                  label="Net quantity"
                  value={firstVariant?.netQuantity || (firstVariant?.weightGrams ? `${firstVariant.weightGrams} g` : "To be announced")}
                />
                <DetailRow label="SKU" value={firstVariant?.sku || "To be announced"} />
                <DetailRow
                  label="MRP"
                  value={firstVariant ? `₹${(firstVariant.mrpPaise / 100).toFixed(2)}` : "To be announced"}
                />
              </dl>
              {!product.isPreview ? (
                <div className="mt-4 flex items-start gap-2 rounded-lg bg-[#f7ecd5] p-3 text-[0.7rem] leading-5 text-[#6b5f4c]">
                  <Info size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
                  Manufacturer, packer, country of origin and consumer care details are
                  published on the physical pack and product label.
                </div>
              ) : (
                <div className="mt-4 flex items-start gap-2 rounded-lg bg-[#f7ecd5] p-3 text-[0.7rem] leading-5 text-[#6b5f4c]">
                  <Info size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
                  Concept artwork shown. Product information and price will be published
                  after the brand configures the product.
                </div>
              )}
            </div>
          </aside>
        </div>
      </section>

      {related.length > 0 && (
        <section className="bg-[#fbf3e2] py-12 sm:py-16">
          <div className="container-page">
            <div className="text-center">
              <p className="eyebrow text-[#8b631f]">Continue exploring</p>
              <h2 className="mt-1 font-display text-4xl text-[#061322]">You may also like</h2>
              <OrnamentDivider tone="dark" className="mx-auto mt-3 max-w-[280px]" />
            </div>
            <div className="mt-7 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="relative overflow-hidden border-t border-[#c99a42]/30 bg-[#071728] py-12 text-center">
        <Image
          src="/assets/art/earth-horizon.webp"
          alt=""
          fill
          sizes="100vw"
          className="object-cover object-top opacity-20"
          aria-hidden="true"
        />
        <div className="container-narrow relative px-4">
          <p className="font-display text-[clamp(2rem,4vw,3.3rem)] text-[#f7dfa4]">
            Vasudhaiva Kutumbakam
          </p>
          <p className="mt-2 text-[0.65rem] uppercase tracking-[0.3em] text-[#f5e5c8]/55">
            The World Is One Family
          </p>
        </div>
      </section>
    </>
  );
}

function DetailRow({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="text-[#756b5b]">{label}</dt>
      <dd className={`text-right font-medium text-[#1f2933] ${valueClassName || ""}`}>{value}</dd>
    </div>
  );
}
