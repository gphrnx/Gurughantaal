import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Globe2, Leaf, Flower2, Users } from "lucide-react";
import { CornerOrnaments, LotusMark, OrnamentDivider } from "@/components/brand/ornaments";
import { Reveal } from "@/components/ui/reveal";

export const metadata = {
  title: "Why Vasudhaiva",
  description:
    "Why Vasudhaiva — harmony, purity, togetherness and a better world, inspired by the philosophy of Vasudhaiva Kutumbakam.",
  alternates: { canonical: "/why-vasudhaiva" },
};

const values = [
  {
    icon: Flower2,
    title: "Harmony",
    text: "A quiet sense of balance and calm for the spaces of everyday life.",
  },
  {
    icon: Leaf,
    title: "Purity",
    text: "A considered approach to fragrance and the rituals that surround it.",
  },
  {
    icon: Users,
    title: "Togetherness",
    text: "Fragrance as a thread between people, memories and places.",
  },
  {
    icon: Globe2,
    title: "A Better World",
    text: "The spirit of one global family, carried in how we think and create.",
  },
];

export default function WhyVasudhaivaPage() {
  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/35">
        <CornerOrnaments />
        <div className="container-page relative grid items-center gap-5 py-10 lg:grid-cols-[0.95fr_1.05fr] lg:py-12">
          <div className="relative z-10 max-w-[525px]">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" />
              A philosophy, not only a fragrance
            </p>
            <h1 className="heading-hero mt-4 !text-[clamp(3.3rem,6.3vw,5.7rem)] text-theme-heading">
              Why
              <br />
              Vasudhaiva?
            </h1>
            <OrnamentDivider className="mt-4 max-w-[290px]" />
            <p className="body-copy mt-4 max-w-md text-[0.9rem]">
              More than a name, Vasudhaiva is a way of life — inspired by the ancient
              Indian philosophy <em className="text-theme-heading">Vasudhaiva Kutumbakam</em>,
              the world is one family.
            </p>
            <p className="mt-3 max-w-md text-[0.8rem] leading-6 text-theme-body">
              It reminds us that the spaces we create, the rituals we keep and the
              people we share them with are all connected.
            </p>
          </div>
          <div className="relative z-0 mx-auto w-full max-w-[700px]">
            <div className="relative overflow-hidden rounded-[20px] border border-[#c99a42]/55 shadow-[0_25px_70px_rgba(0,0,0,0.32)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="A meditating sage above the Earth within a cosmic mandala, with incense and lotus flowers."
                width={1024}
                height={653}
                priority
                sizes="(max-width: 1024px) 100vw, 55vw"
                className="h-auto w-full"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#061322]/20 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      <section className="border-b border-[#c99a42]/25 bg-[#071728] py-10 text-[#fff5df] sm:py-12">
        <div className="container-page grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-[#c99a42]/18">
          {values.map((value, index) => (
            <Reveal key={value.title} delay={index * 0.05}>
              <div className="text-center lg:px-7">
                <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/65 text-[#e7b65a]">
                  <value.icon size={28} strokeWidth={1.15} />
                </span>
                <h2 className="mt-4 font-display text-[1.7rem] font-semibold text-theme-heading">
                  {value.title}
                </h2>
                <p className="mt-2 text-[0.8rem] leading-6 text-theme-body">{value.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="relative overflow-hidden bg-theme-page py-12 sm:py-16">
        <div className="container-page">
          <Reveal>
            <div className="grid overflow-hidden rounded-2xl border border-[#c99a42]/45 bg-[#fff9ec] shadow-[0_20px_55px_rgba(3,14,27,0.1)] md:grid-cols-[1.05fr_0.95fr]">
              <div className="relative min-h-[320px] md:min-h-[430px]">
                <Image
                  src="/assets/ritual/inspiration-lotus.webp"
                  alt="Burning incense beside pink lotus flowers and a traditional incense holder."
                  fill
                  sizes="(max-width: 768px) 100vw, 52vw"
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#fff9ec]/12 md:to-[#fff9ec]" />
              </div>
              <div className="flex flex-col justify-center p-7 sm:p-10">
                <p className="eyebrow text-[#8b631f]">Our Inspiration</p>
                <OrnamentDivider tone="dark" className="mt-2 max-w-[170px]" />
                <h2 className="mt-3 font-display text-[clamp(2.3rem,4vw,3.4rem)] leading-none text-[#061322]">
                  Rooted in India&apos;s aroma heritage.
                </h2>
                <p className="mt-4 text-sm leading-7 text-[#5c5548]">
                  India&apos;s fragrance traditions live in its temples, courtyards,
                  kitchens and festivals. They are passed from one generation to the
                  next through gesture, memory and the familiar scent of a home at prayer.
                </p>
                <p className="mt-3 text-sm leading-7 text-[#5c5548]">
                  Vasudhaiva draws from that inheritance to create agarbatti and
                  dhupbatti that accompany moments of calm, devotion and togetherness —
                  a reminder of the idea of one global family.
                </p>
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {["Tradition-led", "Ritual-inspired", "Thoughtfully presented", "For every home"].map(
                    (item) => (
                      <div key={item} className="flex items-center gap-2 text-[0.78rem] text-[#5c5548]">
                        <LotusMark className="h-4 w-7 text-[#9b7a3f]" />
                        {item}
                      </div>
                    ),
                  )}
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#061322]">
        <div className="relative h-[190px] sm:h-[260px]">
          <Image
            src="/assets/art/earth-horizon.webp"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-top"
            aria-hidden="true"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#061322] via-transparent to-[#061322]" />
        </div>
        <div className="relative -mt-24 pb-14 text-center sm:-mt-32 sm:pb-20">
          <div className="container-narrow px-4">
            <LotusMark className="mx-auto h-10 w-16 text-[#d4a653]" />
            <p className="mt-4 font-display text-[clamp(2rem,4.6vw,3.7rem)] leading-none text-theme-heading">
              Vasudhaiva Kutumbakam
            </p>
            <p className="mt-2 text-[0.65rem] uppercase tracking-[0.3em] text-theme-body">
              The World Is One Family
            </p>
            <Link href="/fragrances" className="btn-gold mt-6">
              Explore Our Fragrances <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
