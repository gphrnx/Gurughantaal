import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { BrandLogo } from "@/components/brand/logo";
import { LotusMark } from "@/components/brand/ornaments";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-theme-page lg:grid-cols-[1.05fr_0.95fr]">
      <div className="cosmic relative hidden overflow-hidden lg:block">
        <Image
          src="/assets/art/hero-sage-earth.webp"
          alt=""
          fill
          priority
          sizes="50vw"
          className="object-cover object-center opacity-55"
          aria-hidden="true"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-theme-bg via-theme-bg/35 to-theme-bg/10" />
        <div className="relative z-10 flex h-full flex-col justify-between p-10">
          <BrandLogo priority />
          <div>
            <LotusMark className="h-10 w-16 text-theme-border" />
            <p className="mt-4 max-w-sm font-display text-4xl leading-tight text-theme-heading">
              Vasudhaiva Kutumbakam
            </p>
            <p className="mt-2 text-[0.68rem] uppercase tracking-[0.3em] text-theme-body">
              The World Is One Family
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col">
        <header className="flex items-center justify-between px-5 py-4 sm:px-8 lg:hidden">
          <BrandLogo />
          <Link href="/" className="text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
            Back to store
          </Link>
        </header>
        <main className="flex flex-1 items-center justify-center px-5 py-8 sm:px-8">
          <div className="w-full max-w-md">{children}</div>
        </main>
        <footer className="px-5 py-5 text-center text-[0.68rem] text-[#7d7260] sm:px-8">
          <Link href="/" className="link-gold">
            Return to Vasudhaiva
          </Link>
          <span className="mx-2">·</span>
          <Link href="/policies/privacy" className="link-gold">
            Privacy
          </Link>
          <span className="mx-2">·</span>
          <Link href="/policies/terms" className="link-gold">
            Terms
          </Link>
        </footer>
      </div>
    </div>
  );
}
