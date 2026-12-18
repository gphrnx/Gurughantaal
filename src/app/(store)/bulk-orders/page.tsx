import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Building2, Handshake, PackageCheck, Send } from "lucide-react";
import { CornerOrnaments, OrnamentDivider } from "@/components/brand/ornaments";
import { ContactForm } from "@/components/forms/contact-form";
import { business } from "@/lib/env";

export const metadata = {
  title: "Business & Bulk Enquiries",
  description:
    "Enquire about bulk orders, wholesale supply and distributorship opportunities with Vasudhaiva agarbatti and dhupbatti.",
  alternates: { canonical: "/bulk-orders" },
};

const audiences = [
  {
    icon: Building2,
    title: "Retail & wholesale",
    text: "Explore the collection for your store, gifting requirement or retail assortment.",
  },
  {
    icon: Handshake,
    title: "Distributorship",
    text: "Discuss regional distribution and long-term supply partnerships.",
  },
  {
    icon: PackageCheck,
    title: "Corporate & events",
    text: "Share your quantity, packaging and delivery requirements for a considered quotation.",
  },
];

export default function BulkOrdersPage() {
  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/35">
        <CornerOrnaments />
        <div className="container-page relative grid items-center gap-5 py-10 lg:grid-cols-[0.95fr_1.05fr] lg:py-12">
          <div className="relative z-10 max-w-[535px]">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" /> Partner with Vasudhaiva
            </p>
            <h1 className="heading-hero mt-4 !text-[clamp(3rem,6vw,5.3rem)] text-theme-heading">
              Business &amp;
              <br />
              Bulk Enquiries
            </h1>
            <OrnamentDivider className="mt-4 max-w-[290px]" />
            <p className="body-copy mt-4 max-w-md text-[0.92rem]">
              For wholesale, distribution, corporate gifting and larger quantity requirements,
              tell us what you need. Our team will review your enquiry and respond with the
              next steps.
            </p>
          </div>
          <div className="relative z-0 mx-auto w-full max-w-[680px]">
            <div className="relative overflow-hidden rounded-[20px] border border-[#c99a42]/50 shadow-[0_22px_60px_rgba(0,0,0,0.3)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="Vasudhaiva brand artwork with a meditating sage above the Earth."
                width={1024}
                height={653}
                priority
                sizes="(max-width: 1024px) 100vw, 54vw"
                className="h-auto w-full"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#061322]/16 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      <section className="bg-theme-page py-10 sm:py-14">
        <div className="container-page grid gap-6 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow text-theme-eyebrow-surface">How we can work together</p>
            <h2 className="mt-1 font-display text-[clamp(2.2rem,4vw,3.2rem)] leading-none text-theme-heading-surface">
              A considered supply conversation.
            </h2>
            <div className="mt-5 space-y-3">
              {audiences.map((item) => (
                <div key={item.title} className="flex items-start gap-3 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#c99a42]/45 text-[#8b631f]">
                    <item.icon size={18} strokeWidth={1.5} />
                  </span>
                  <div>
                    <h3 className="font-display text-xl text-[#061322]">{item.title}</h3>
                    <p className="mt-0.5 text-[0.78rem] leading-5 text-[#5c5548]">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-5 rounded-xl border border-[#c99a42]/25 bg-[#f7ecd5] p-4 text-[0.75rem] leading-6 text-[#6b5f4c]">
              <p>
                Please include your city, expected quantity and timeline so we can respond
                usefully. Bulk pricing and availability are confirmed individually; nothing on
                this page is a quotation.
              </p>
              {business.bulkEmail && (
                <p className="mt-2">
                  Prefer email?{" "}
                  <a href={`mailto:${business.bulkEmail}`} className="link-gold">
                    {business.bulkEmail}
                  </a>
                </p>
              )}
            </div>
          </div>

          <div className="card-parchment p-5 sm:p-7">
            <div className="relative z-[1]">
              <div className="text-center">
                <p className="eyebrow text-[#8b631f]">Business enquiry</p>
                <h2 className="mt-1 font-display text-[clamp(2rem,3.5vw,2.8rem)] text-[#061322]">
                  Tell us about your requirement
                </h2>
                <OrnamentDivider tone="dark" className="mx-auto mt-2 max-w-[200px]" />
              </div>
              <div className="mt-5">
                <ContactForm
                  defaultEnquiryType="bulk"
                  defaultMessage="Hello Vasudhaiva team, I would like to discuss a bulk/wholesale requirement. City: \nExpected quantity: \nTimeline: \nAdditional details: "
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-theme-border/25 bg-theme-surface-dark py-10 text-center">
        <div className="container-narrow px-4">
          <Send size={24} className="mx-auto text-theme-border" />
          <h2 className="mt-3 font-display text-3xl text-theme-heading">Explore the collection first?</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-theme-body">
            Browse all thirteen fragrance varieties and the formats currently published.
          </p>
          <Link href="/fragrances" className="btn-gold mt-4">
            View Fragrances <ArrowRight size={15} />
          </Link>
        </div>
      </section>
    </>
  );
}
