import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  FlameKindling,
  Flower2,
  House,
  Leaf,
  Sparkles,
  Users,
} from "lucide-react";
import { CornerOrnaments, LotusMark, OrnamentDivider } from "@/components/brand/ornaments";
import { FragranceCard, ProductCard } from "@/components/catalogue/fragrance-card";
import { Reveal } from "@/components/ui/reveal";
import { getFragranceCatalogue } from "@/lib/catalogue";
import { business } from "@/lib/env";
import { absoluteUrl, safeJsonLd } from "@/lib/utils";

export const metadata = {
  title: "GURU GHANTAAL SUGANDHI & DHOOPBATTI",
  description:
    "Discover Vasudhaiva agarbatti and dhupbatti — a curated collection of traditional and contemporary Indian fragrances for ritual, home and quiet moments.",
  alternates: { canonical: "/" },
};

const highlights = [
  {
    icon: Leaf,
    title: "Rooted in tradition",
    text: "Inspired by India's fragrance and ritual heritage.",
  },
  {
    icon: FlameKindling,
    title: "Made for ritual",
    text: "A quiet companion for prayer and contemplation.",
  },
  {
    icon: House,
    title: "Everyday moments",
    text: "For home, work and spaces of devotion.",
  },
  {
    icon: Flower2,
    title: "A fragrance for every mood",
    text: "Thirteen varieties to discover and explore.",
  },
];

const values = [
  {
    icon: Flower2,
    title: "Rooted in ritual",
    text: "Incense has always marked the moments between the ordinary and the sacred. We honour that inheritance with quiet, considered fragrance.",
  },
  {
    icon: Sparkles,
    title: "Made for contemplation",
    text: "Fragrances composed to accompany meditation, prayer and pauses — never to demand attention, only to hold space.",
  },
  {
    icon: House,
    title: "A place for every home",
    text: "From morning prayer to an evening reset, Vasudhaiva is designed for the rituals that make a house feel like home.",
  },
  {
    icon: Users,
    title: "One connected family",
    text: "Vasudhaiva Kutumbakam is our guiding thought: the world is one family. It shapes how we think about fragrance, care and connection.",
  },
];

export default async function HomePage() {
  const catalogue = await getFragranceCatalogue();
  const featured = catalogue
    .flatMap((fragrance) => fragrance.products)
    .filter((product) => product.featured && product.variants.length > 0)
    .slice(0, 4);

  const sameAs = Object.values(business.social).filter((url): url is string => Boolean(url));
  const orgJsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: business.name,
    url: absoluteUrl("/"),
    logo: absoluteUrl("/assets/brand/vasudhaiva-logo.png"),
    ...(business.phone ? { telephone: business.phone } : {}),
    ...(business.email ? { email: business.email } : {}),
    ...(business.address ? { address: business.address } : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(orgJsonLd) }}
      />
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/40">
        <CornerOrnaments />
        <div className="smoke left-[45%] top-16 hidden lg:block" aria-hidden="true" />
        <div className="smoke smoke-two left-[55%] top-8 hidden lg:block" aria-hidden="true" />

        <div className="container-page relative grid gap-6 pb-10 pt-9 sm:pt-12 lg:min-h-[620px] lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-8 lg:pb-6 lg:pt-5">
          <div className="relative z-10 max-w-[560px] pb-2 lg:pb-12">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" aria-hidden="true" />
              Inspired by tradition · Made for ritual
            </p>

            <h1 className="heading-hero mt-4 !text-[clamp(2.2rem,4.1vw,3.75rem)] !leading-[1.02] !tracking-[-0.02em] text-theme-heading">
              GURU GHANTAAL
              <br />
              SUGANDHI &amp; DHOOPBATTI
            </h1>

            <div className="mt-5 flex items-center gap-3">
              <LotusMark className="h-7 w-11 text-theme-border" />
              <div className="h-px flex-1 max-w-[290px] bg-gradient-to-r from-theme-border to-transparent" />
            </div>

            <p className="mt-4 font-display text-[clamp(1.55rem,2.6vw,2.25rem)] font-medium leading-[1.05] text-theme-header-text">
              Fragrances that Purify,
              <br className="hidden sm:block" /> Calm and Connect.
            </p>

            <p className="body-copy mt-4 max-w-[470px] text-[0.92rem] leading-6 sm:text-[0.98rem]">
              A curated range of traditional and contemporary aromas for your home,
              prayers and quiet moments — created to bring a sense of stillness to
              everyday life.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href="/fragrances" className="btn-gold">
                Explore All Fragrances
                <ArrowRight size={16} />
              </Link>
              <Link href="/fragrances" className="btn-outline">
                Shop Now
              </Link>
            </div>
          </div>

          <div className="relative z-0 mx-auto w-full max-w-[720px] lg:-mr-8 lg:max-w-none">
            <div className="relative overflow-hidden rounded-[22px] border border-[#c99a42]/55 shadow-[0_25px_80px_rgba(0,0,0,0.32)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="A meditating sage above the Earth within a golden mandala, surrounded by incense, flowers and a cosmic sky."
                width={1024}
                height={653}
                preload
                fetchPriority="high"
                sizes="(max-width: 1024px) 100vw, 55vw"
                className="h-auto w-full object-contain"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061322]/26 via-transparent to-[#061322]/8" />
              <div className="pointer-events-none absolute inset-0 rounded-[22px] ring-1 ring-inset ring-[#f7dfa4]/15" />
              <p className="absolute bottom-3 right-3 rounded-full bg-[#061322]/78 px-2.5 py-0.5 text-[0.55rem] uppercase tracking-[0.15em] text-[#f5e5c8]/90 backdrop-blur-sm">
                Illustrative brand artwork
              </p>
            </div>
            <svg
              viewBox="0 0 120 120"
              className="absolute -bottom-5 -left-7 hidden h-20 w-20 text-[#c99a42] opacity-70 lg:block"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth=".8" />
              <circle cx="60" cy="60" r="38" stroke="currentColor" strokeWidth=".6" />
              {Array.from({ length: 12 }).map((_, index) => (
                <ellipse
                  key={index}
                  cx="60"
                  cy="60"
                  rx="7"
                  ry="32"
                  stroke="currentColor"
                  strokeWidth=".55"
                  transform={`rotate(${index * 30} 60 60)`}
                />
              ))}
              <circle cx="60" cy="60" r="4" fill="currentColor" />
            </svg>
          </div>
        </div>

        <div className="relative border-t border-theme-border/35 bg-theme-surface-dark/75">
          <div className="container-page grid grid-cols-2 divide-x divide-theme-border/20 py-5 sm:grid-cols-4 sm:py-6">
            {highlights.map((item) => (
              <div
                key={item.title}
                className="flex items-center gap-3 px-3 py-3 sm:justify-center sm:px-2 lg:gap-4"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-theme-border/65 text-theme-eyebrow sm:h-11 sm:w-11">
                  <item.icon size={19} strokeWidth={1.35} />
                </span>
                <div>
                  <h2 className="font-display text-[1rem] font-semibold leading-tight text-theme-heading sm:text-[1.05rem]">
                    {item.title}
                  </h2>
                  <p className="mt-0.5 text-[0.61rem] leading-4 text-theme-body sm:text-[0.64rem]">
                    {item.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="cosmic relative overflow-hidden pb-16 pt-12 sm:pb-20 sm:pt-16" aria-labelledby="fragrance-heading">
        <div className="container-page">
          <Reveal>
            <div className="text-center">
              <p className="eyebrow text-theme-eyebrow">The Collection</p>
              <h2 id="fragrance-heading" className="heading-section mt-2 text-theme-heading">
                Explore Our Fragrances
              </h2>
              <OrnamentDivider className="mx-auto mt-4 max-w-[340px]" />
              <p className="body-copy mx-auto mt-4 max-w-xl text-[0.9rem]">
                A diverse collection of timeless aromas for every mood and occasion.
              </p>
            </div>
          </Reveal>

          <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
            {catalogue.map((fragrance, index) => (
              <Reveal key={fragrance.slug} delay={Math.min(index * 0.025, 0.2)} className="h-full">
                <FragranceCard
                  fragrance={fragrance}
                  product={fragrance.products[0]}
                  className="h-full"
                />
              </Reveal>
            ))}
          </div>

          <div className="mt-9 text-center">
            <Link href="/fragrances" className="btn-gold">
              View the Full Collection
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-theme-page py-14 sm:py-20" aria-labelledby="categories-heading">
        <div className="container-page">
          <Reveal>
            <div className="text-center">
              <p className="eyebrow text-theme-eyebrow-surface">Two forms, one ritual</p>
              <h2 id="categories-heading" className="heading-section mt-2 text-theme-heading-surface">
                Shop by Category
              </h2>
              <OrnamentDivider tone="dark" className="mx-auto mt-4 max-w-[300px]" />
            </div>
          </Reveal>

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            <Link
              href="/fragrances?type=agarbatti"
              className="group relative overflow-hidden rounded-2xl border border-theme-border/45 bg-theme-surface-dark text-theme-header-text shadow-[0_18px_45px_rgba(3,14,27,0.14)]"
            >
              <div className="relative aspect-[16/10] overflow-hidden">
                <Image
                  src="/assets/ritual/journey-incense.webp"
                  alt="Incense sticks burning beside flowers in warm golden light"
                  fill
                  sizes="(max-width: 768px) 100vw, 600px"
                  className="object-cover transition duration-700 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-theme-surface-dark via-theme-surface-dark/35 to-transparent" />
              </div>
              <div className="relative -mt-16 px-6 pb-6 sm:px-8 sm:pb-8">
                <p className="font-hindi text-sm text-theme-eyebrow">सुगंधी</p>
                <h3 className="mt-1 font-display text-4xl font-medium text-theme-heading">SUGANDHI</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-theme-body">
                  Incense sticks for prayer, meditation and the quiet rituals that
                  shape a home.
                </p>
                <span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-theme-heading">
                  Explore SUGANDHI <ArrowRight size={14} className="transition group-hover:translate-x-1" />
                </span>
              </div>
            </Link>

            <Link
              href="/fragrances?type=dhupbatti"
              className="group relative overflow-hidden rounded-2xl border border-theme-border/50 bg-theme-card text-theme-heading-surface shadow-[0_18px_45px_rgba(3,14,27,0.12)]"
            >
              <div className="relative aspect-[16/10] overflow-hidden">
                <Image
                  src="/assets/ritual/commitment-resins.webp"
                  alt="Resins, flowers and a traditional brass incense vessel"
                  fill
                  sizes="(max-width: 768px) 100vw, 600px"
                  className="object-cover transition duration-700 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-theme-card via-theme-card/25 to-transparent" />
              </div>
              <div className="relative -mt-16 px-6 pb-6 sm:px-8 sm:pb-8">
                <p className="font-hindi text-sm text-theme-eyebrow-surface">धूपबत्ती</p>
                <h3 className="mt-1 font-display text-4xl font-medium text-theme-heading-surface">DHOOPBATTI</h3>
                <p className="mt-2 max-w-sm text-sm leading-6 text-theme-muted">
                  Dhoop offerings for a slower, more grounded fragrance ritual.
                </p>
                <span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-theme-eyebrow-surface">
                  Explore DHOOPBATTI <ArrowRight size={14} className="transition group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          </div>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="bg-theme-card-elevated py-14 sm:py-20" aria-labelledby="featured-heading">
          <div className="container-page">
            <Reveal>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="eyebrow text-theme-eyebrow-surface">Chosen by the house</p>
                  <h2 id="featured-heading" className="heading-section mt-2 text-theme-heading-surface">
                    Featured Fragrances
                  </h2>
                </div>
                <Link href="/fragrances?featured=true" className="btn-outline-dark">
                  View Featured <ArrowRight size={15} />
                </Link>
              </div>
            </Reveal>
            <div className="mt-7 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {featured.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="cosmic relative overflow-hidden py-16 sm:py-20" aria-labelledby="why-heading">
        <div className="container-page">
          <Reveal>
            <div className="text-center">
              <p className="eyebrow text-theme-eyebrow">Our philosophy</p>
              <h2 id="why-heading" className="heading-section mt-2 text-theme-heading">
                Why Choose Vasudhaiva?
              </h2>
              <OrnamentDivider className="mx-auto mt-4 max-w-[360px]" />
            </div>
          </Reveal>

          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-theme-border/20">
            {values.map((value, index) => (
              <Reveal key={value.title} delay={index * 0.07}>
                <div className="px-4 text-center lg:px-7">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-theme-border/60 text-theme-eyebrow">
                    <value.icon size={28} strokeWidth={1.15} />
                  </span>
                  <h3 className="mt-4 font-display text-[1.5rem] font-semibold text-theme-heading">
                    {value.title}
                  </h3>
                  <p className="mt-2 text-[0.8rem] leading-6 text-theme-body">{value.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-theme-bg">
        <div className="relative h-[180px] sm:h-[240px]">
          <Image
            src="/assets/art/earth-horizon.webp"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-top"
            aria-hidden="true"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-theme-bg via-transparent to-theme-bg" />
        </div>
        <div className="relative -mt-24 pb-14 text-center sm:-mt-32 sm:pb-20">
          <div className="container-narrow px-4">
            <LotusMark className="mx-auto h-10 w-16 text-theme-border" />
            <p className="mt-4 font-display text-[clamp(1.4rem,2.8vw,2.25rem)] italic text-theme-heading">
              Find Your Signature Fragrance
            </p>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-theme-body">
              Explore the complete Vasudhaiva collection of agarbatti and dhupbatti,
              crafted around tradition, care and the rituals that bring us together.
            </p>
            <Link href="/fragrances" className="btn-gold mt-6">
              Shop All Fragrances
              <ArrowRight size={16} />
            </Link>
            <p className="mt-9 font-display text-[clamp(2rem,4vw,3.5rem)] leading-none text-theme-heading">
              Vasudhaiva Kutumbakam
            </p>
            <p className="mt-2 text-[0.64rem] uppercase tracking-[0.3em] text-theme-body">
              The World Is One Family
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
