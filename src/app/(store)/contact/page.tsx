import Image from "next/image";
import Link from "next/link";
import { Building2, Clock3, Mail, MapPin, Phone, Send } from "lucide-react";
import { CornerOrnaments, LotusMark, OrnamentDivider } from "@/components/brand/ornaments";
import { ContactForm } from "@/components/forms/contact-form";
import { business } from "@/lib/env";
import { enquiryTypes } from "@/lib/site";
import type { ContactFormInput } from "@/lib/validation/contact";

export const metadata = {
  title: "Contact Us",
  description:
    "Contact Vasudhaiva for product enquiries, order support, bulk orders, wholesale partnerships and distributorship enquiries.",
  alternates: { canonical: "/contact" },
};

type SearchParams = Promise<{
  type?: string;
  fragrance?: string;
}>;

export default async function ContactPage({ searchParams }: { searchParams?: SearchParams }) {
  const params = searchParams ? await searchParams : {};
  const validEnquiryTypes = new Set(enquiryTypes.map((item) => item.value));
  const defaultEnquiryType =
    params.type && validEnquiryTypes.has(params.type as ContactFormInput["enquiryType"])
      ? (params.type as ContactFormInput["enquiryType"])
      : "product";
  const fragranceName = params.fragrance?.trim();
  const defaultMessage = fragranceName
    ? `I would like to enquire about ${fragranceName}.`
    : "";
  const contactCards = [
    {
      icon: Phone,
      title: "Call Us",
      lines: business.phone ? [business.phone, business.hours || ""] : ["Contact number being verified"],
      href: business.phone ? `tel:${business.phone}` : null,
    },
    {
      icon: Mail,
      title: "Email Us",
      lines: business.email ? [business.email] : ["Customer care email being verified"],
      href: business.email ? `mailto:${business.email}` : null,
    },
    {
      icon: MapPin,
      title: "Visit Us",
      lines: business.address ? [business.address] : ["Business address being verified"],
      href: null,
    },
    {
      icon: Building2,
      title: "Business / Bulk Enquiry",
      lines: business.bulkEmail ? [business.bulkEmail] : ["Use the enquiry form for bulk and wholesale"],
      href: business.bulkEmail ? `mailto:${business.bulkEmail}` : null,
    },
  ];

  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-theme-border/35">
        <CornerOrnaments />
        <div className="container-page relative grid items-center gap-5 py-10 lg:grid-cols-[0.9fr_1.1fr] lg:py-12">
          <div className="relative z-10 max-w-[500px]">
            <p className="eyebrow flex items-center gap-3 text-theme-eyebrow">
              <span className="h-px w-8 bg-theme-border" />
              We would love to hear from you
            </p>
            <h1 className="heading-hero mt-4 !text-[clamp(3.5rem,7vw,6.2rem)] text-theme-heading">
              Contact Us
            </h1>
            <OrnamentDivider className="mt-4 max-w-[270px]" />
            <p className="body-copy mt-4 max-w-md text-[0.92rem]">
              For product enquiries, bulk orders, partnerships or any support,
              feel free to reach out.
            </p>
          </div>
          <div className="relative z-0 mx-auto w-full max-w-[700px]">
            <div className="relative overflow-hidden rounded-[20px] border border-[#c99a42]/55 shadow-[0_25px_70px_rgba(0,0,0,0.32)]">
              <Image
                src="/assets/art/hero-sage-earth.webp"
                alt="The Vasudhaiva meditating sage above the Earth, framed by a golden mandala and cosmic sky."
                width={1024}
                height={653}
                priority
                sizes="(max-width: 1024px) 100vw, 55vw"
                className="h-auto w-full"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#061322]/18 to-transparent" />
            </div>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-theme-page py-10 sm:py-14">
        <div className="container-page grid gap-6 lg:grid-cols-[0.78fr_1.22fr] lg:gap-8">
          <div className="space-y-3">
            {contactCards.map((card) => {
              const content = (
                <div className="flex items-start gap-4">
                  <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-theme-border/60 bg-theme-card-elevated/80 text-theme-eyebrow-surface">
                    <card.icon size={20} strokeWidth={1.5} />
                  </span>
                  <div>
                    <h2 className="font-display text-[1.35rem] font-semibold leading-tight text-theme-heading">
                      {card.title}
                    </h2>
                    {card.lines.filter(Boolean).map((line) => (
                      <p key={line} className="mt-1 text-[0.8rem] leading-5 text-theme-body">
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              );
              return card.href ? (
                <a
                  key={card.title}
                  href={card.href}
                  className="block rounded-xl border border-theme-border/45 bg-theme-surface-dark p-4 transition hover:border-theme-border sm:p-5"
                >
                  {content}
                </a>
              ) : (
                <div
                  key={card.title}
                  className="rounded-xl border border-theme-border/45 bg-theme-surface-dark p-4 sm:p-5"
                >
                  {content}
                </div>
              );
            })}
            <div className="rounded-xl border border-[#c99a42]/25 bg-[#f7ecd5] p-4 text-[0.72rem] leading-5 text-[#6b5f4c]">
              <p className="flex items-start gap-2">
                <Clock3 size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
                {business.hours
                  ? `Support hours: ${business.hours}`
                  : "Support hours will be published once confirmed by the business."}
              </p>
              <p className="mt-2">
                We never ask for payment credentials, OTPs or card details over
                phone, email or messaging.
              </p>
            </div>
          </div>

          <div className="card-parchment p-5 sm:p-7 lg:p-8">
            <div className="relative z-[1]">
              <div className="text-center">
                <p className="eyebrow text-[#8b631f]">Write to us</p>
                <h2 className="mt-1 font-display text-[clamp(2.1rem,3.6vw,2.9rem)] text-[#061322]">
                  Send Us a Message
                </h2>
                <OrnamentDivider tone="dark" className="mx-auto mt-2 max-w-[200px]" />
              </div>
              <div className="mt-5">
                <ContactForm
                  defaultEnquiryType={defaultEnquiryType}
                  defaultMessage={defaultMessage}
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#061322]">
        <div className="relative h-[180px] sm:h-[240px]">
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
            <p className="mt-4 font-display text-[clamp(2rem,4.6vw,3.7rem)] leading-none text-[#f7dfa4]">
              Vasudhaiva Kutumbakam
            </p>
            <p className="mt-2 text-[0.65rem] uppercase tracking-[0.3em] text-[#fff5df]/80">
              The World Is One Family
            </p>
            <Link href="/fragrances" className="btn-gold mt-6">
              <Send size={15} /> Explore Our Fragrances
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
