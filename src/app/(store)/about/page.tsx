import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Infinity as InfinityIcon, Leaf, Flower2, Users } from "lucide-react";
import { CornerOrnaments, LotusMark, OrnamentDivider } from "@/components/brand/ornaments";
import { Reveal } from "@/components/ui/reveal";

export const metadata = {
  title: "About Us",
  description:
    "The essence of Vasudhaiva — an Indian agarbatti and dhupbatti brand inspired by the philosophy Vasudhaiva Kutumbakam, the world is one family.",
  alternates: { canonical: "/about" },
};

const beliefs = [
  {
    icon: Leaf,
    title: "Purity",
    text: "A considered approach to fragrance and the rituals it accompanies.",
  },
  {
    icon: Flower2,
    title: "Well-being",
    text: "Space for calm, reflection and a more mindful everyday rhythm.",
  },
  {
    icon: Users,
    title: "Togetherness",
    text: "Fragrances that accompany the moments we share and the spaces we keep.",
  },
  {
    icon: InfinityIcon,
    title: "Timeless tradition",
    text: "Rooted in India's fragrance heritage, carried gently into modern life.",
  },
];

const commitments = [
  "Tradition-led fragrance exploration",
  "Clear, considered product information",
  "Care in presentation and everyday use",
  "Respect for the rituals that shape a home",
  "A philosophy of connection and togetherness",
];

export default function AboutPage() {
  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/35">
        <CornerOrnaments />
        <div className="container-page relative grid items-center gap-5 py-10 lg:grid-cols-[0.92fr_1.08fr] lg:py-12">
          <div className="relative z-10 max-w-[520px]">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" />
              About Us
            </p>
            <h1 className="heading-hero mt-4 !text-[clamp(3.3rem,6.4vw,5.8rem)] text-theme-heading">
              The Essence
              <br />
              <span className="text-[0.85em]">of Vasudhaiva</span>
            </h1>
            <OrnamentDivider className="mt-4 max-w-[290px]" />
            <p className="body-copy mt-4 max-w-md text-[0.9rem]">
              Vasudhaiva is more than a brand — it is a philosophy. Inspired by the
              timeless ideal of <em className="text-theme-heading">Vasudhaiva Kutumbakam</em>,
              we explore agarbatti and dhupbatti as rituals of purity, peace and
              connection.
            </p>
            <p className="mt-3 max-w-md text-[0.8rem] leading-6 text-theme-body">
              The World Is One Family — a reminder that the spaces we care for are
              part of a much larger whole.
            </p>
          </div>
          <div className="relative z-0 mx-auto w-full max-w-[700px]">
            <div className="relative overflow-hidden rounded-[20px] border border-[#c99a42]/55 shadow-[0_25px_70px_rgba(0,0,0,0.32)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="A meditating sage within a golden mandala above the Earth, surrounded by incense and flowers."
                width={1024}
                height={653}
                priority
                sizes="(max-width: 1024px) 100vw, 55vw"
                className="h-auto w-full"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#061322]/22 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#f9f0dd] py-12 sm:py-16">
        <div className="container-page">
          <Reveal>
            <div className="grid overflow-hidden rounded-2xl border border-[#c99a42]/45 bg-[#fff9ec] shadow-[0_20px_55px_rgba(3,14,27,0.1)] md:grid-cols-[1.05fr_0.95fr]">
              <div className="relative min-h-[280px] md:min-h-[390px]">
                <Image
                  src="/assets/ritual/journey-incense.webp"
                  alt="Traditional incense sticks burning in front of a brass vessel and white flowers."
                  fill
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-transparent to-[#fff9ec]/12 md:to-[#fff9ec]" />
              </div>
              <div className="flex flex-col justify-center p-7 sm:p-10">
                <p className="eyebrow text-[#8b631f]">Our Journey</p>
                <OrnamentDivider tone="dark" className="mt-2 max-w-[170px]" />
                <h2 className="mt-3 font-display text-[clamp(2.3rem,4vw,3.3rem)] leading-none text-[#061322]">
                  A fragrance tradition, thoughtfully carried forward.
                </h2>
                <p className="mt-4 text-sm leading-7 text-[#5c5548]">
                  Born from a deep respect for India&apos;s rich aroma traditions,
                  Vasudhaiva was created to bring thoughtful, expressive fragrances to
                  modern homes, workplaces and places of worship.
                </p>
                <p className="mt-3 text-sm leading-7 text-[#5c5548]">
                  Our approach begins with the ritual itself: the strike of a match,
                  the first curl of smoke, and the quiet that follows. The collection
                  spans tradition and contemporary mood, inviting each person to find
                  their own signature fragrance.
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="cosmic relative overflow-hidden py-14 sm:py-18" aria-labelledby="belief-heading">
        <div className="container-page">
          <Reveal>
            <div className="text-center">
              <p className="eyebrow text-theme-eyebrow">What guides us</p>
              <h2 id="belief-heading" className="heading-section mt-2 text-theme-heading">
                Our Belief
              </h2>
              <OrnamentDivider className="mx-auto mt-4 max-w-[300px]" />
            </div>
          </Reveal>
          <div className="mt-9 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-theme-border/20">
            {beliefs.map((belief, index) => (
              <Reveal key={belief.title} delay={index * 0.06}>
                <div className="px-5 text-center">
                  <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-theme-border/60 text-theme-eyebrow">
                    <belief.icon size={27} strokeWidth={1.2} />
                  </span>
                  <h3 className="mt-4 font-display text-[1.65rem] font-semibold text-theme-heading">
                    {belief.title}
                  </h3>
                  <p className="mt-2 text-[0.8rem] leading-6 text-theme-body">{belief.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-theme-page py-12 sm:py-16">
        <div className="container-page">
          <Reveal>
            <div className="grid overflow-hidden rounded-2xl border border-theme-border/45 bg-theme-card-subtle shadow-[0_20px_55px_rgba(3,14,27,0.1)] md:grid-cols-[0.9fr_1.1fr]">
              <div className="flex flex-col justify-center p-7 sm:p-10">
                <p className="eyebrow text-[#8b631f]">Our Commitment</p>
                <OrnamentDivider tone="dark" className="mt-2 max-w-[160px]" />
                <h2 className="mt-3 font-display text-[clamp(2.3rem,4vw,3.4rem)] leading-none text-[#061322]">
                  Thoughtful in every detail.
                </h2>
                <ul className="mt-5 space-y-3">
                  {commitments.map((item) => (
                    <li key={item} className="flex items-center gap-3 text-sm text-[#4f4637]">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[#b98b43]/50 bg-[#fff9ec] text-[#7a561d]">
                        <Check size={13} strokeWidth={2.5} />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-[0.7rem] leading-5 text-[#766b59]">
                  These are brand commitments and aspirations. Product-specific
                  information, certifications and sourcing details are published only
                  when verified by the business.
                </p>
              </div>
              <div className="relative min-h-[320px]">
                <Image
                  src="/assets/ritual/commitment-resins.webp"
                  alt="A bowl of golden resins, pink flowers and sandalwood beside a traditional brass vessel."
                  fill
                  sizes="(max-width: 768px) 100vw, 52vw"
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-l from-transparent to-[#f7ecd5]/20" />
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
