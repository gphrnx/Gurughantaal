import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Flower2, PackageOpen, Sparkles } from "lucide-react";
import { CornerOrnaments, LotusMark, OrnamentDivider } from "@/components/brand/ornaments";
import { CatalogueFilters } from "@/components/catalogue/catalogue-filters";
import { FragranceCard } from "@/components/catalogue/fragrance-card";
import { Reveal } from "@/components/ui/reveal";
import { getFragranceCatalogue } from "@/lib/catalogue";

export const metadata = {
  title: "Our Fragrances",
  description:
    "Explore all thirteen Vasudhaiva fragrance varieties across agarbatti and dhupbatti. Filter by fragrance family, product type, availability and price.",
  alternates: { canonical: "/fragrances" },
};

type SearchParams = Promise<{
  category?: string;
  type?: string;
  q?: string;
  minPrice?: string;
  maxPrice?: string;
  inStock?: string;
  sort?: string;
  featured?: string;
  page?: string;
}>;

const categories = new Set([
  "floral",
  "woody",
  "herbal",
  "spiritual",
  "traditional",
  "refreshing",
]);

export default async function FragrancesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const catalogue = await getFragranceCatalogue();
  const q = (params.q || "").trim().toLowerCase();
  const category = params.category && categories.has(params.category) ? params.category : "all";
  const type = params.type === "agarbatti" || params.type === "dhupbatti" ? params.type : "all";
  const sort = params.sort || "featured";
  const minPrice = Number.isFinite(Number(params.minPrice)) ? Math.max(0, Number(params.minPrice)) : 0;
  const maxPrice = Number.isFinite(Number(params.maxPrice)) ? Math.max(0, Number(params.maxPrice)) : 0;
  const inStockOnly = params.inStock === "true";
  const priceAvailable = catalogue.some((fragrance) =>
    fragrance.products.some((product) => product.variants.length > 0),
  );

  let filtered = catalogue.filter((fragrance) => {
    if (category !== "all" && fragrance.category !== category) return false;
    if (q && !`${fragrance.englishName} ${fragrance.hindiName} ${fragrance.description}`.toLowerCase().includes(q)) {
      return false;
    }
    if (type !== "all") {
      const matchingProducts = fragrance.products.filter((product) => product.productType === type);
      if (matchingProducts.length === 0) return false;
    }
    if (inStockOnly) {
      if (!fragrance.products.some((product) => product.inStock)) return false;
    }
    if (priceAvailable && (minPrice > 0 || maxPrice > 0)) {
      const productPrices = fragrance.products
        .flatMap((product) => product.variants.map((variant) => variant.pricePaise))
        .filter((price) => price > 0);
      if (productPrices.length === 0) return false;
      const lowest = Math.min(...productPrices);
      if (minPrice > 0 && lowest < minPrice) return false;
      if (maxPrice > 0 && lowest > maxPrice) return false;
    }
    if (params.featured === "true" && !fragrance.products.some((product) => product.featured)) {
      return false;
    }
    return true;
  });

  filtered = filtered.sort((a, b) => {
    if (sort === "name") return a.englishName.localeCompare(b.englishName);
    if (sort === "price-asc" || sort === "price-desc") {
      const priceOf = (fragrance: (typeof filtered)[number]) => {
        const prices = fragrance.products
          .flatMap((product) => product.variants.map((variant) => variant.pricePaise))
          .filter((price) => price > 0);
        return prices.length ? Math.min(...prices) : Number.MAX_SAFE_INTEGER;
      };
      return sort === "price-asc" ? priceOf(a) - priceOf(b) : priceOf(b) - priceOf(a);
    }
    if (sort === "newest") {
      return String(b.products[0]?.createdAt ?? "").localeCompare(String(a.products[0]?.createdAt ?? ""));
    }
    return Number(b.products.some((product) => product.featured)) - Number(a.products.some((product) => product.featured));
  });

  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/35">
        <CornerOrnaments />
        <div className="container-page relative grid items-center gap-5 py-10 lg:grid-cols-[0.92fr_1.08fr] lg:py-12">
          <div className="relative z-10 max-w-[535px]">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" />
              The Vasudhaiva collection
            </p>
            <h1 className="heading-hero mt-4 !text-[clamp(3.5rem,7vw,6.4rem)] text-theme-heading">
              Our
              <br />
              Fragrances
            </h1>
            <OrnamentDivider className="mt-4 max-w-[260px]" />
            <p className="body-copy mt-4 max-w-md text-[0.92rem]">
              A curated collection of traditional and contemporary aromas to purify
              your space, calm your mind, and uplift every moment.
            </p>
            <div className="mt-6 grid max-w-lg grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { icon: Flower2, label: "Thirteen varieties" },
                { icon: Sparkles, label: "Tradition inspired" },
                { icon: PackageOpen, label: "SUGANDHI & DHOOPBATTI" },
                { icon: LotusMark, label: "Made for ritual" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-2 text-theme-body">
                  <item.icon className="h-5 w-5 shrink-0 text-theme-border" size={18} />
                  <span className="text-[0.67rem] leading-4">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="relative z-0 mx-auto w-full max-w-[680px]">
            <div className="relative overflow-hidden rounded-[20px] border border-[#c99a42]/50 shadow-[0_22px_60px_rgba(0,0,0,0.3)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="The Vasudhaiva meditating sage surrounded by a sacred mandala, Earth, incense and lotus flowers."
                width={1024}
                height={653}
                preload
                fetchPriority="high"
                sizes="(max-width: 1024px) 100vw, 54vw"
                className="h-auto w-full"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061322]/16 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      <section className="relative bg-theme-page pb-16 pt-4 sm:pb-20" aria-labelledby="collection-heading">
        <div className="container-page">
          <Suspense
            fallback={
              <div className="relative z-10 -mt-6 h-[180px] animate-pulse rounded-2xl border border-theme-border/30 bg-theme-card sm:-mt-8" />
            }
          >
            <CatalogueFilters total={filtered.length} priceAvailable={priceAvailable} />
          </Suspense>

          <div className="mt-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow text-theme-eyebrow-surface">Fragrance library</p>
                <h2 id="collection-heading" className="mt-1 font-display text-[2.4rem] leading-none text-theme-heading-surface">
                  {category === "all"
                    ? "All Fragrances"
                    : category.charAt(0).toUpperCase() + category.slice(1)}
                </h2>
              </div>
              <p className="text-xs text-theme-muted">
                {filtered.length} of {catalogue.length} fragrances
              </p>
            </div>

            {filtered.length > 0 ? (
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-4">
                {filtered.map((fragrance, index) => (
                  <Reveal key={fragrance.slug} delay={Math.min(index * 0.025, 0.15)} className="h-full">
                    <FragranceCard
                      fragrance={fragrance}
                      product={fragrance.products[0]}
                    />
                  </Reveal>
                ))}
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-theme-border/35 bg-theme-card-elevated px-6 py-14 text-center">
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-theme-border/35 text-theme-eyebrow-surface">
                  <Flower2 size={26} strokeWidth={1.2} />
                </span>
                <h3 className="mt-4 font-display text-3xl text-theme-heading-surface">No fragrances match</h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-theme-muted">
                  Try a different fragrance family, product type or search. Product formats
                  and pricing appear here only after they have been configured.
                </p>
                <Link href="/fragrances" className="btn-gold mt-5">
                  Clear All Filters
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden border-t border-theme-border/25 bg-theme-surface-dark py-12 text-center sm:py-16">
        <div className="container-narrow px-4">
          <LotusMark className="mx-auto h-8 w-12 text-theme-border" />
          <h2 className="mt-3 font-display text-[clamp(2rem,4vw,3.1rem)] text-theme-heading">
            Find Your Signature Fragrance
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-theme-body">
            Explore the complete range of Vasudhaiva agarbatti and dhupbatti,
            composed around tradition, care and the rituals of everyday life.
          </p>
          <Link href="/fragrances" className="btn-gold mt-5">
            View All Fragrances <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </>
  );
}
