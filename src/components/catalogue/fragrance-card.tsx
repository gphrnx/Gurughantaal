import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { CatalogueImage } from "@/components/catalogue/catalogue-image";
import { productTypeLabels } from "@/lib/site";
import type { FragranceView, ProductView } from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";

function getPurchaseSummary(product: ProductView | undefined) {
  const variants = product?.variants ?? [];
  const eligibleVariants = variants.filter(
    (variant) => variant.active && variant.pricePaise > 0 && variant.availableStock > 0,
  );
  const displayVariant = eligibleVariants[0] ?? variants[0];
  const minPrice = variants.length ? Math.min(...variants.map((v) => v.pricePaise)) : null;
  const maxPrice = variants.length ? Math.max(...variants.map((v) => v.pricePaise)) : null;

  return {
    variants,
    eligibleVariants,
    displayVariant,
    hasMultipleVariants: variants.length > 1,
    hasMixedPrices: minPrice !== null && maxPrice !== null && minPrice !== maxPrice,
    minPrice,
    inStock: eligibleVariants.length > 0,
  };
}

export function FragranceCard({
  fragrance,
  product,
  priority = false,
  className,
}: {
  fragrance: FragranceView;
  product?: ProductView;
  priority?: boolean;
  className?: string;
}) {
  const currentProduct = product ?? fragrance.products[0];
  const detailHref = currentProduct
    ? `/products/${currentProduct.slug}`
    : `/contact?type=product&fragrance=${encodeURIComponent(fragrance.englishName)}`;
  const formatLabel = currentProduct?.productType
    ? productTypeLabels[currentProduct.productType]
    : currentProduct?.isPreview
      ? "Collection preview"
      : currentProduct
        ? "Format pending"
        : "Coming soon";

  const {
    variants,
    eligibleVariants,
    displayVariant,
    hasMultipleVariants,
    hasMixedPrices,
    minPrice,
    inStock,
  } = getPurchaseSummary(currentProduct);
  const hasMultipleFormats = fragrance.products.length > 1;
  const showSelectOptions = hasMultipleVariants || hasMultipleFormats;

  return (
    <article
      className={cn(
        "card-parchment group flex h-full flex-col p-4 pb-4.5 sm:p-5",
        className,
      )}
    >
      <div className="relative z-[1] flex min-h-[4.25rem] flex-col justify-center text-center sm:min-h-[4.5rem]">
        <h3 className="font-hindi-display text-[1.05rem] font-semibold leading-tight text-theme-heading-surface sm:text-[1.15rem]">
          {fragrance.hindiName}
        </h3>
        <p className="mt-0.5 font-display text-[1.12rem] font-semibold leading-tight text-theme-heading-surface">
          {fragrance.englishName}
        </p>
      </div>

      <Link href={detailHref} className="relative z-[1] mt-2 block" tabIndex={-1} aria-hidden="true">
        <div className="product-image-well aspect-[2.3]">
          <CatalogueImage
            src={fragrance.image}
            alt={currentProduct?.images[0]?.alt || `${fragrance.englishName} incense illustration`}
            fallbackTitle={fragrance.englishName}
            fill
            loading={priority ? "eager" : undefined}
            sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 220px"
            className="object-cover object-center mix-blend-multiply"
          />
        </div>
      </Link>

      <p className="relative z-[1] mt-3 line-clamp-3 min-h-[3.35rem] text-center text-[0.76rem] leading-[1.45] text-theme-body-surface sm:min-h-[3.5rem] sm:text-[0.8rem]">
        {fragrance.description}
      </p>

      <div className="relative z-[1] mt-3 flex min-h-[2.85rem] flex-wrap content-start items-center justify-center gap-1.5">
        <span className="badge badge-gold whitespace-nowrap !text-[0.6rem]">{formatLabel}</span>
        {variants.length > 0 && (
          <span
            className={cn(
              "badge whitespace-nowrap !text-[0.6rem]",
              inStock ? "badge-success" : "badge-danger",
            )}
          >
            {inStock ? "In stock" : "Out of stock"}
          </span>
        )}
        {displayVariant && (
          <span className="text-center text-[0.66rem] font-medium leading-tight text-[#6c6253]">
            {hasMultipleVariants
              ? `${variants.length} pack sizes`
              : inStock
                ? `${displayVariant.packLabel} · ${displayVariant.availableStock} available`
                : displayVariant.packLabel}
          </span>
        )}
      </div>

      <div className="relative z-[1] mt-auto pt-3">
        {currentProduct && displayVariant ? (
          <div className="space-y-2.5 border-t border-[#b98b43]/22 pt-3">
            <div className="flex min-h-[1.35rem] items-baseline justify-between gap-2">
              <p className="whitespace-nowrap font-display text-lg font-semibold leading-none text-[#061322]">
                {hasMixedPrices && minPrice !== null
                  ? `From ${formatINR(minPrice)}`
                  : formatINR(displayVariant.pricePaise)}
              </p>
              {displayVariant.mrpPaise > displayVariant.pricePaise && !hasMixedPrices && (
                <p className="whitespace-nowrap text-[0.68rem] text-[#665c4d] line-through">
                  MRP {formatINR(displayVariant.mrpPaise)}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Link
                href={detailHref}
                className="btn-outline-dark btn-sm w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
              >
                View Product
              </Link>
              {showSelectOptions ? (
                <Link
                  href={detailHref}
                  className="btn-gold btn-sm w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
                >
                  Select Options
                  <ArrowRight size={14} className="shrink-0" />
                </Link>
              ) : eligibleVariants.length === 1 ? (
                <AddToCartButton
                  product={currentProduct}
                  variant={eligibleVariants[0]}
                  className="w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
                />
              ) : null}
            </div>
          </div>
        ) : (
          <Link
            href={detailHref}
            className="btn-gold btn-sm w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
          >
            {currentProduct ? "View Product" : "Enquire"}
            <ArrowRight size={14} className="shrink-0" />
          </Link>
        )}
      </div>
    </article>
  );
}

export function ProductCard({
  product,
  priority = false,
}: {
  product: ProductView;
  priority?: boolean;
}) {
  const {
    variants,
    eligibleVariants,
    displayVariant,
    hasMultipleVariants,
    hasMixedPrices,
    minPrice,
    inStock,
  } = getPurchaseSummary(product);

  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-[#c99a42]/35 bg-[#fffaf0] shadow-[0_10px_30px_rgba(3,14,27,0.08)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_42px_rgba(3,14,27,0.14)]">
      <Link href={`/products/${product.slug}`} className="relative block aspect-[4/3] overflow-hidden bg-[#f3e4c7]">
        <CatalogueImage
          src={product.image}
          alt={product.images[0]?.alt || product.englishName}
          fallbackTitle={product.englishName}
          fill
          loading={priority ? "eager" : undefined}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 280px"
          className="object-contain p-3 transition duration-500 group-hover:scale-[1.025]"
        />
        {product.featured && (
          <span className="badge badge-dark absolute left-3 top-3">House selection</span>
        )}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <p className="line-clamp-1 font-hindi text-sm text-[#7a571e]">{product.hindiName}</p>
        <Link
          href={`/products/${product.slug}`}
          className="mt-0.5 line-clamp-2 min-h-[3.1rem] font-display text-xl font-semibold leading-tight text-[#061322] hover:text-[#8b631f]"
        >
          {product.englishName}
        </Link>
        <p className="mt-1.5 line-clamp-2 min-h-[2.5rem] text-[0.78rem] leading-5 text-[#6f6657]">
          {product.shortDescription}
        </p>
        <div className="mt-2 flex min-h-[2.6rem] flex-wrap content-start items-center gap-1.5">
          {product.productType && (
            <span className="badge badge-gold whitespace-nowrap !text-[0.6rem]">{productTypeLabels[product.productType]}</span>
          )}
          {variants.length > 0 && (
            <span className={cn("badge whitespace-nowrap !text-[0.6rem]", inStock ? "badge-success" : "badge-danger")}>
              {inStock ? "In stock" : "Out of stock"}
            </span>
          )}
          {displayVariant && (
            <span className="text-[0.66rem] leading-tight text-[#7d7260]">
              {hasMultipleVariants
                ? `${variants.length} pack sizes`
                : inStock
                  ? `${displayVariant.packLabel} · ${displayVariant.availableStock} available`
                  : displayVariant.packLabel}
            </span>
          )}
        </div>
        <div className="mt-auto space-y-2.5 border-t border-[#b98b43]/22 pt-3">
          <div className="flex min-h-[1.35rem] items-baseline justify-between gap-2">
            {displayVariant ? (
              <>
                <p className="whitespace-nowrap font-display text-xl font-semibold leading-none text-[#061322]">
                  {hasMixedPrices && minPrice !== null
                    ? `From ${formatINR(minPrice)}`
                    : formatINR(displayVariant.pricePaise)}
                </p>
                {displayVariant.mrpPaise > displayVariant.pricePaise && !hasMixedPrices && (
                  <p className="whitespace-nowrap text-[0.65rem] text-[#665c4d] line-through">
                    MRP {formatINR(displayVariant.mrpPaise)}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-[#7d7260]">
                {product.isPreview ? "Collection preview" : "Unavailable"}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Link
              href={`/products/${product.slug}`}
              className="btn-outline-dark btn-sm w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
            >
              View Product
            </Link>
            {hasMultipleVariants ? (
              <Link
                href={`/products/${product.slug}`}
                className="btn-gold btn-sm w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
              >
                Select Options
                <ArrowRight size={14} className="shrink-0" />
              </Link>
            ) : eligibleVariants.length === 1 ? (
              <AddToCartButton
                product={product}
                variant={eligibleVariants[0]}
                className="w-full whitespace-nowrap !px-3 !text-[0.76rem] sm:!px-4 sm:!text-[0.8rem]"
              />
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}
