import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, LifeBuoy } from "lucide-react";
import { CornerOrnaments, OrnamentDivider } from "@/components/brand/ornaments";
import { getPolicy, policies } from "@/lib/policies";

type PageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return policies.map((policy) => ({ slug: policy.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const policy = getPolicy(slug);
  if (!policy) return { title: "Policy not found" };
  return {
    title: policy.title,
    description: policy.description,
    alternates: { canonical: `/policies/${policy.slug}` },
  };
}

export default async function PolicyPage({ params }: PageProps) {
  const { slug } = await params;
  const policy = getPolicy(slug);
  if (!policy) notFound();

  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-[#c99a42]/35">
        <CornerOrnaments />
        <div className="container-page relative py-9 lg:py-11">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f5e5c8]/70 hover:text-[#f7dfa4]">
            <ArrowLeft size={14} /> Back to home
          </Link>
          <p className="eyebrow mt-5 flex items-center gap-3 text-[#d8b56b]">
            <span className="h-px w-8 bg-[#c99a42]" /> Store policies
          </p>
          <h1 className="heading-hero mt-3 !text-[clamp(2.8rem,5.5vw,4.8rem)] text-[#f7dfa4]">{policy.title}</h1>
          <OrnamentDivider className="mt-4 max-w-[300px]" />
          <p className="body-copy mt-4 max-w-2xl text-[0.9rem]">{policy.description}</p>
          <p className="mt-3 text-[0.68rem] uppercase tracking-[0.18em] text-[#f5e5c8]/45">
            Last updated {policy.updated}
          </p>
        </div>
      </section>

      <section className="bg-[#f9f0dd] py-10 sm:py-14">
        <div className="container-page grid gap-6 lg:grid-cols-[0.25fr_0.75fr]">
          <aside className="h-fit rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 lg:sticky lg:top-[120px]">
            <p className="flex items-center gap-2 text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-[#8b631f]">
              <FileText size={14} /> Policies
            </p>
            <nav className="mt-3" aria-label="Store policies">
              <ul className="space-y-1">
                {policies.map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      href={`/policies/${entry.slug}`}
                      aria-current={entry.slug === policy.slug ? "page" : undefined}
                      className={`block rounded-lg px-3 py-2 text-[0.78rem] transition ${
                        entry.slug === policy.slug
                          ? "bg-[#0b2038] font-semibold text-[#f7dfa4]"
                          : "text-[#5c5548] hover:bg-[#c99a42]/10 hover:text-[#061322]"
                      }`}
                    >
                      <span className={entry.slug === policy.slug ? "text-[#f7dfa4]" : ""}>
                        {entry.title}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-4 border-t border-[#b98b43]/25 pt-3">
              <p className="text-[0.7rem] leading-5 text-[#766b59]">
                Questions about this policy?
              </p>
              <Link href="/contact" className="link-gold mt-1 inline-flex items-center gap-1 text-[0.72rem]">
                <LifeBuoy size={13} /> Contact us
              </Link>
            </div>
          </aside>

          <article className="prose-brand rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5 sm:p-8">
            {policy.sections.map((section) => (
              <section key={section.heading}>
                <h2>{section.heading}</h2>
                {section.paragraphs?.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
                {section.bullets && (
                  <ul>
                    {section.bullets.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
            <div className="mt-8 rounded-lg border border-[#c99a42]/30 bg-[#f7ecd5] p-4">
              <p className="!mb-1 font-semibold text-[#061322]">Policy review</p>
              <p className="!mb-0 text-[0.8rem]">
                This policy is published as part of the store&apos;s operating framework and is
                reviewed as operations, service providers and legal requirements are finalised.
                Statutory rights under applicable Indian law are not affected.
              </p>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
