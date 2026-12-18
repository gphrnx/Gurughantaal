import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Mail, MapPin, Phone } from "lucide-react";
import { BrandLogo } from "@/components/brand/logo";
import { business, razorpayConfigured } from "@/lib/env";
import { accountLinks, shopLinks, supportLinks } from "@/lib/site";

function FooterLink({ href, label }: { href: string; label: string }) {
  return (
    <li>
      <Link
        href={href}
        className="group inline-flex min-h-[32px] items-center gap-1.5 py-1 text-[0.85rem] leading-5 text-theme-footer-muted transition-colors hover:text-theme-heading"
      >
        {label}
        <ArrowUpRight
          size={11}
          className="opacity-0 transition group-hover:opacity-100"
          aria-hidden="true"
        />
      </Link>
    </li>
  );
}

export function StoreFooter() {
  const year = new Date().getFullYear();
  const hasSocial = Object.values(business.social).some(Boolean);

  return (
    <footer className="relative overflow-hidden border-t border-theme-border/30 bg-theme-footer-bg text-theme-footer-text">
      <div className="relative h-[120px] w-full overflow-hidden sm:h-[170px]">
        <Image
          src="/assets/art/earth-horizon.webp"
          alt=""
          fill
          sizes="100vw"
          className="object-cover object-top opacity-80"
          aria-hidden="true"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-theme-footer-bg via-transparent to-theme-footer-bg" />
        <div className="absolute inset-x-0 bottom-4 flex flex-col items-center px-4 text-center sm:bottom-8">
          <p className="font-display text-[clamp(1.8rem,3.5vw,3rem)] leading-none text-theme-heading">
            Vasudhaiva Kutumbakam
          </p>
          <p className="mt-2 text-[0.62rem] uppercase tracking-[0.32em] text-theme-footer-muted sm:text-[0.7rem]">
            The World Is One Family
          </p>
        </div>
      </div>

      <div className="container-page relative grid gap-10 border-t border-theme-border/28 py-12 md:grid-cols-2 lg:grid-cols-[1.45fr_1fr_1.1fr_1fr] lg:gap-8 lg:py-16">
        <div>
          <BrandLogo />
          <p className="mt-5 max-w-sm text-sm leading-7 text-theme-footer-muted">
            Traditional Indian agarbatti and dhupbatti, created for everyday rituals,
            quiet contemplation and the spaces that hold us together.
          </p>
          <div className="mt-5 space-y-2.5 text-sm text-theme-footer-muted">
            {business.phone && (
              <a href={`tel:${business.phone}`} className="flex items-start gap-2.5 hover:text-theme-heading">
                <Phone size={15} className="mt-1 shrink-0 text-theme-border" />
                {business.phone}
              </a>
            )}
            {business.email && (
              <a href={`mailto:${business.email}`} className="flex items-start gap-2.5 hover:text-theme-heading">
                <Mail size={15} className="mt-1 shrink-0 text-theme-border" />
                {business.email}
              </a>
            )}
            {business.address && (
              <p className="flex items-start gap-2.5">
                <MapPin size={15} className="mt-1 shrink-0 text-theme-border" />
                {business.address}
              </p>
            )}
            {!business.phone && !business.email && (
              <p className="max-w-xs text-[0.8rem] leading-6 text-theme-footer-muted">
                Contact details will be published once verified. Our enquiry desk is available
                through the contact form.
              </p>
            )}
          </div>
          {hasSocial && (
            <div className="mt-5 flex gap-2">
              {business.social.instagram && (
                <SocialLink href={business.social.instagram} label="Instagram">
                  <InstagramIcon />
                </SocialLink>
              )}
              {business.social.facebook && (
                <SocialLink href={business.social.facebook} label="Facebook">
                  <FacebookIcon />
                </SocialLink>
              )}
              {business.social.youtube && (
                <SocialLink href={business.social.youtube} label="YouTube">
                  <YoutubeIcon />
                </SocialLink>
              )}
            </div>
          )}
        </div>

        <FooterColumn title="Shop">
          {shopLinks.map((link) => (
            <FooterLink key={link.href} {...link} />
          ))}
        </FooterColumn>

        <FooterColumn title="Customer Care">
          {supportLinks.map((link) => (
            <FooterLink key={link.href} {...link} />
          ))}
        </FooterColumn>

        <FooterColumn title="Your Account">
          {accountLinks.map((link) => (
            <FooterLink key={link.href} {...link} />
          ))}
        </FooterColumn>
      </div>

      <div className="container-page flex flex-col gap-5 border-t border-theme-border/20 py-6 text-[0.72rem] text-theme-footer-muted sm:flex-row sm:items-center sm:justify-between">
        <p>
          © {year} Vasudhaiva. All rights reserved.{" "}
          <span className="hidden sm:inline">·</span>{" "}
          <Link href="/policies/terms" className="hover:text-theme-heading">
            Terms
          </Link>{" "}
          ·{" "}
          <Link href="/policies/privacy" className="hover:text-theme-heading">
            Privacy
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-theme-footer-muted">Secure payments</span>
          {razorpayConfigured ? (
            <span className="rounded border border-theme-border/30 px-2 py-1 text-theme-footer-text">
              UPI · Cards · Net Banking via Razorpay
            </span>
          ) : (
            <span className="rounded border border-theme-border/30 px-2 py-1 text-theme-footer-muted">
              Payment gateway configuration pending
            </span>
          )}
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="font-display text-lg font-semibold tracking-wide text-theme-heading">{title}</h2>
      <div className="mt-4 h-px w-9 bg-theme-border/55" />
      <ul className="mt-4 space-y-0.5">{children}</ul>
    </div>
  );
}

function SocialLink({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="grid h-9 w-9 place-items-center rounded-full border border-[#c99a42]/35 text-[#f5e5c8]/70 transition hover:border-[#e7b65a] hover:text-[#f7dfa4]"
    >
      {children}
    </a>
  );
}


function InstagramIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14.5 8.5V6.8c0-.9.5-1.3 1.4-1.3H18V2.2h-3c-3 0-4.5 1.9-4.5 4.4v1.9H8v3.4h2.5V22h4v-10h2.9l.5-3.5h-3.4Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
    </svg>
  );
}

function YoutubeIcon() {
  return (
    <svg width="17" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="4" stroke="currentColor" strokeWidth="1.5" />
      <path d="m10 9 5 3-5 3V9Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
