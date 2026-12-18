"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Menu,
  Search,
  ShoppingBag,
  UserRound,
  X,
  ChevronRight,
} from "lucide-react";
import { BrandLogo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { OverlayPanel } from "@/components/ui/overlay-panel";
import { useHydrated } from "@/hooks/use-hydrated";
import { mainNavigation } from "@/lib/site";
import { cn } from "@/lib/utils";
import { selectCartCount, useCartStore } from "@/store/cart-store";
import { useUIStore } from "@/store/ui-store";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function HeaderClient({
  isAuthenticated,
  announcement,
  logoUrl,
  businessName = "Vasudhaiva",
}: {
  isAuthenticated: boolean;
  announcement?: string | null;
  logoUrl?: string | null;
  businessName?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const hydrated = useHydrated();
  const cartCount = useCartStore(selectCartCount);
  const {
    openCart,
    searchOpen,
    openSearch,
    closeSearch,
    mobileNavOpen,
    setMobileNavOpen,
  } = useUIStore();
  const [searchValue, setSearchValue] = useState("");

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname, setMobileNavOpen]);

  const visibleCartCount = hydrated ? cartCount : 0;

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    const query = searchValue.trim();
    closeSearch();
    router.push(query ? `/fragrances?q=${encodeURIComponent(query)}` : "/fragrances");
  }

  return (
    <>
      {announcement && (
        <div className="bg-theme-border px-3 py-1.5 text-center text-[0.68rem] font-medium tracking-[0.02em] text-[#061322] sm:text-[0.72rem]">
          {announcement}
        </div>
      )}
      <header className="sticky top-0 z-50 border-b border-theme-border/55 bg-theme-header-bg text-theme-header-text shadow-[0_10px_30px_rgba(2,9,18,0.13)] backdrop-blur-md">
        <div className="container-page flex h-[76px] items-center justify-between gap-2 lg:h-[92px] lg:gap-4">
          <BrandLogo
            priority
            className="relative z-10"
            imageClassName="max-h-11 sm:max-h-14 lg:max-h-16"
            src={logoUrl}
            brandName={businessName}
          />

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {mainNavigation.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative rounded-full px-3.5 py-2 text-[0.78rem] font-medium tracking-[0.015em] transition-colors xl:px-4 xl:text-[0.83rem]",
                    active ? "text-theme-heading" : "text-theme-header-muted hover:text-theme-heading",
                  )}
                >
                  {item.label}
                  {active && (
                    <span className="absolute inset-x-3.5 -bottom-0.5 h-px bg-theme-border" aria-hidden="true" />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            <ThemeToggle variant="segmented" className="hidden md:inline-flex" />
            <ThemeToggle variant="compact" className="md:hidden" />

            <IconButton label="Search fragrances" onClick={openSearch}>
              <Search size={20} strokeWidth={1.6} />
            </IconButton>

            <Link
              href={isAuthenticated ? "/account" : "/login?next=/account"}
              aria-label={isAuthenticated ? "My account" : "Sign in to your account"}
              className="hidden h-11 w-11 shrink-0 place-items-center rounded-full text-theme-header-muted transition hover:bg-theme-border-soft/30 hover:text-theme-heading sm:grid"
            >
              <UserRound size={20} strokeWidth={1.6} />
            </Link>

            <button
              type="button"
              onClick={openCart}
              aria-label={`Shopping cart, ${visibleCartCount} item${visibleCartCount === 1 ? "" : "s"}`}
              className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-theme-header-muted transition hover:bg-theme-border-soft/30 hover:text-theme-heading"
            >
              <ShoppingBag size={20} strokeWidth={1.6} />
              <span
                className="absolute right-0.5 top-0.5 grid min-h-[18px] min-w-[18px] place-items-center rounded-full bg-theme-primary px-1 text-[0.61rem] font-bold text-theme-primary-text"
                aria-hidden="true"
              >
                {visibleCartCount}
              </span>
            </button>

            <span className="ml-1 hidden md:inline-flex">
              <Link href="/fragrances" className="btn-gold !min-h-[38px] !px-4 !text-[0.76rem]">
                Shop Now
              </Link>
            </span>

            <IconButton
              label={mobileNavOpen ? "Close navigation menu" : "Open navigation menu"}
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="lg:hidden"
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? <X size={22} /> : <Menu size={22} />}
            </IconButton>
          </div>
        </div>
      </header>

      <OverlayPanel
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        title="Navigation"
        position="left"
        widthClass="max-w-sm"
        hideClose
      >
        <div className="flex h-full flex-col bg-theme-surface-dark text-theme-header-text">
          <div className="flex items-center justify-between border-b border-theme-border/30 px-5 py-4">
            <BrandLogo src={logoUrl} brandName={businessName} />
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="grid h-11 w-11 place-items-center rounded-full border border-theme-border/40 touch-manipulation"
              aria-label="Close navigation menu"
            >
              <X size={20} />
            </button>
          </div>
          <nav aria-label="Mobile primary" className="flex-1 overflow-y-auto overscroll-contain px-4 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <ul className="space-y-1">
              {mainNavigation.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-12 items-center justify-between rounded-lg px-4 font-display text-2xl transition",
                        active
                          ? "bg-theme-border/15 text-theme-heading"
                          : "text-theme-header-muted hover:bg-theme-border-soft/20",
                      )}
                    >
                      {item.label}
                      <ChevronRight size={18} className="text-theme-border" />
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="my-6 gold-rule" />
            <div className="mb-4 flex justify-center">
              <ThemeToggle variant="segmented" />
            </div>
            <div className="grid gap-2">
              <Link href={isAuthenticated ? "/account" : "/login"} className="btn-outline w-full">
                <UserRound size={17} />
                {isAuthenticated ? "My Account" : "Sign In"}
              </Link>
              <Link href="/fragrances" className="btn-gold w-full">
                <ShoppingBag size={17} />
                Shop All Fragrances
              </Link>
            </div>
            <p className="mt-8 text-center font-display text-xl text-theme-heading">
              Vasudhaiva Kutumbakam
            </p>
            <p className="mt-1 text-center text-[0.7rem] uppercase tracking-[0.2em] text-theme-header-muted">
              The World Is One Family
            </p>
          </nav>
        </div>
      </OverlayPanel>

      <OverlayPanel
        open={searchOpen}
        onClose={closeSearch}
        title="Search fragrances"
        position="center"
        widthClass="max-w-xl"
      >
        <div className="p-6 pt-8 sm:p-9 sm:pt-10">
          <p className="eyebrow text-theme-eyebrow-surface">Search the collection</p>
          <h2 className="mt-2 font-display text-3xl text-theme-heading-surface">Find your fragrance</h2>
          <form onSubmit={submitSearch} className="mt-5 flex gap-2">
            <label htmlFor="site-search" className="sr-only">
              Search by fragrance name
            </label>
            <input
              id="site-search"
              type="search"
              autoFocus
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder="Kasturi, Oud, Lavender…"
              className="field"
            />
            <button type="submit" className="btn-dark !rounded-lg px-5" aria-label="Search">
              <Search size={19} />
            </button>
          </form>
          <div className="mt-5 flex flex-wrap gap-2">
            {["Kasturi", "Oud Scented", "Lavender Masala", "Kashi Scented"].map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setSearchValue(term)}
                className="rounded-full border border-[#c99a42]/30 px-3 py-1.5 text-xs text-[#5c5548] transition hover:border-[#c99a42] hover:text-[#061322]"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      </OverlayPanel>
    </>
  );
}

function IconButton({
  children,
  label,
  onClick,
  className,
  ...props
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "grid h-11 w-11 shrink-0 place-items-center rounded-full text-theme-header-muted transition hover:bg-theme-border-soft/30 hover:text-theme-heading",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
