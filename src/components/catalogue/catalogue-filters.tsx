"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { fragranceCategories } from "@/lib/fragrances";
import { cn } from "@/lib/utils";

const sortOptions = [
  { value: "featured", label: "Featured first" },
  { value: "name", label: "Name: A to Z" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "newest", label: "Newest first" },
];

export function CatalogueFilters({
  total,
  priceAvailable,
}: {
  total: number;
  priceAvailable: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const currentCategory = searchParams.get("category") || "all";
  const currentType = searchParams.get("type") || "all";
  const currentSort = searchParams.get("sort") || "featured";
  const [searchValue, setSearchValue] = useState(searchParams.get("q") || "");
  const [minPrice, setMinPrice] = useState(searchParams.get("minPrice") || "");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("maxPrice") || "");
  const activeFilterCount = ["category", "type", "q", "minPrice", "maxPrice", "inStock"].filter(
    (key) => searchParams.get(key) && searchParams.get(key) !== "all",
  ).length;

  function pushParams(updates: Record<string, string | null>) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(updates).forEach(([key, value]) => {
      if (!value || value === "all") params.delete(key);
      else params.set(key, value);
    });
    startTransition(() => {
      router.push(`${pathname}${params.size ? `?${params.toString()}` : ""}`, { scroll: false });
    });
  }

  useEffect(() => {
    const query = searchParams.get("q") || "";
    if (query === searchValue) return;
    const timer = window.setTimeout(() => {
      pushParams({ q: searchValue || null });
    }, 450);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchValue]);

  function submitPrice(event: React.FormEvent) {
    event.preventDefault();
    pushParams({
      minPrice: minPrice ? String(Math.max(0, Math.round(Number(minPrice) * 100))) : null,
      maxPrice: maxPrice ? String(Math.max(0, Math.round(Number(maxPrice) * 100))) : null,
    });
  }

  function reset() {
    setSearchValue("");
    setMinPrice("");
    setMaxPrice("");
    startTransition(() => router.push(pathname, { scroll: false }));
  }

  return (
    <div className="relative z-10 -mt-6 sm:-mt-8">
      <div className="rounded-2xl border border-[#c99a42]/45 bg-[#f8ecd3] p-3 shadow-[0_16px_45px_rgba(3,14,27,0.16)] sm:p-4">
        <div
          className="hide-scrollbar flex gap-1 overflow-x-auto border-b border-[#b98b43]/25 pb-3"
          role="group"
          aria-label="Filter by fragrance category"
        >
          {fragranceCategories.map((category) => {
            const active = currentCategory === category.value;
            return (
              <button
                key={category.value}
                type="button"
                aria-pressed={active}
                onClick={() => pushParams({ category: category.value })}
                className={cn(
                  "flex min-h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[0.74rem] font-semibold transition",
                  active
                    ? "bg-[#0b2038] text-[#f7dfa4] shadow"
                    : "text-[#534a3c] hover:bg-[#c99a42]/10 hover:text-[#061322]",
                )}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    active ? "bg-[#e7b65a]" : "bg-[#b98b43]/55",
                  )}
                  aria-hidden="true"
                />
                {category.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative flex-1">
            <span className="sr-only">Search fragrances</span>
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8b631f]" aria-hidden="true" />
            <input
              type="search"
              value={searchValue}
              onChange={(event) => setSearchValue(event.target.value)}
              placeholder="Search by fragrance name…"
              className="field !min-h-[42px] !rounded-full !bg-[#fffaf0]/75 !pl-10"
            />
          </label>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <label>
              <span className="sr-only">Product type</span>
              <select
                value={currentType}
                onChange={(event) => pushParams({ type: event.target.value })}
                className="field !min-h-[42px] !w-full !rounded-full !bg-[#fffaf0]/75 !py-0 text-[0.76rem] sm:!w-auto"
              >
                <option value="all">All product types</option>
                <option value="agarbatti">Agarbatti</option>
                <option value="dhupbatti">Dhupbatti</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Sort products</span>
              <select
                value={currentSort}
                onChange={(event) => pushParams({ sort: event.target.value })}
                className="field !min-h-[42px] !w-full !rounded-full !bg-[#fffaf0]/75 !py-0 text-[0.76rem] sm:!w-auto"
              >
                {sortOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <details className="group mt-2 border-t border-[#b98b43]/20 pt-2">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded px-1 text-[0.74rem] font-semibold text-[#6f5a36] [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal size={14} />
            Price &amp; availability
            {activeFilterCount > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#c99a42]/20 px-1 text-[0.62rem]">
                {activeFilterCount}
              </span>
            )}
          </summary>
          <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-end">
            <form onSubmit={submitPrice} className="flex items-end gap-2">
              <label className="text-[0.68rem] font-medium text-[#6a5f4d]">
                Min ₹
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  value={minPrice}
                  onChange={(event) => setMinPrice(event.target.value)}
                  disabled={!priceAvailable}
                  placeholder="0"
                  className="field mt-1 !min-h-[38px] !w-24 !rounded-lg !py-1 text-xs disabled:opacity-50"
                />
              </label>
              <span className="pb-2 text-[#8b8070]">–</span>
              <label className="text-[0.68rem] font-medium text-[#6a5f4d]">
                Max ₹
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  value={maxPrice}
                  onChange={(event) => setMaxPrice(event.target.value)}
                  disabled={!priceAvailable}
                  placeholder="Any"
                  className="field mt-1 !min-h-[38px] !w-24 !rounded-lg !py-1 text-xs disabled:opacity-50"
                />
              </label>
              <button
                type="submit"
                disabled={!priceAvailable}
                className="btn-outline-dark btn-sm !min-h-[38px] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Apply
              </button>
            </form>
            <label className="flex min-h-[38px] cursor-pointer items-center gap-2 text-[0.74rem] text-[#5c5548]">
              <input
                type="checkbox"
                checked={searchParams.get("inStock") === "true"}
                onChange={(event) => pushParams({ inStock: event.target.checked ? "true" : null })}
                className="h-4 w-4 accent-[#8b631f]"
              />
              In stock only
            </label>
            {!priceAvailable && (
              <p className="text-[0.68rem] leading-4 text-[#857b6a]">
                Price filtering becomes available once product pricing is configured.
              </p>
            )}
          </div>
        </details>

        <div className="mt-2 flex items-center justify-between gap-2 text-[0.68rem] text-[#766b59]">
          <p aria-live="polite">
            {pending ? "Updating…" : `${total} fragrance${total === 1 ? "" : "s"}`}
          </p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1 font-semibold text-[#7a561d] hover:text-[#061322]"
            >
              <X size={12} /> Clear filters
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
