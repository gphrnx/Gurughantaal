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
      <div className="relative z-[1] text-center">
        <h3 className="font-hindi-display text-[1.05rem] font-semibold leading-tight text-[#201d18] sm:text-[1.15rem]">
          {fragrance.hindiName}
        </h3>
        <p className="mt-0.5 font-display text-[1.12rem] font-semibold leading-tight text-[#373127]">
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
            priority={priority}
            sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 220px"
            className="object-cover object-center mix-blend-multiply"
          />
        </div>
      </Link>

      <p className="relative z-[1] mt-3 text-center text-[0.76rem] leading-[1.45] text-[#5d5344] sm:text-[0.8rem]">
        {fragrance.description}
      </p>

      <div className="relative z-[1] mt-3 flex flex-wrap items-center justify-center gap-1.5">
        <span className="badge badge-gold !text-[0.6rem]">{formatLabel}</span>
        {variants.length > 0 && (
          <span
            className={cn(
              "badge !text-[0.6rem]",
              inStock ? "badge-success" : "badge-danger",
            )}
          >
            {inStock ? "In stock" : "Out of stock"}
          </span>
        )}
        {displayVariant && (
          <span className="text-[0.66rem] font-medium text-[#6c6253]">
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
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-lg font-semibold leading-none text-[#061322]">
                {hasMixedPrices && minPrice !== null
                  ? `From ${formatINR(minPrice)}`
                  : formatINR(displayVariant.pricePaise)}
              </p>
              {displayVariant.mrpPaise > displayVariant.pricePaise && !hasMixedPrices && (
                <p className="text-[0.68rem] text-[#7d7260] line-through">
                  MRP {formatINR(displayVariant.mrpPaise)}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={detailHref} className="btn-outline-dark btn-sm flex-1">
                View Product
              </Link>
              {showSelectOptions ? (
                <Link href={detailHref} className="btn-gold btn-sm flex-1">
                  Select Options
                  <ArrowRight size={14} />
                </Link>
              ) : eligibleVariants.length === 1 ? (
                <AddToCartButton
                  product={currentProduct}
                  variant={eligibleVariants[0]}
                  className="flex-1"
                />
              ) : null}
            </div>
          </div>
        ) : (
          <Link href={detailHref} className="btn-gold btn-sm w-full">
            {currentProduct ? "View Product" : "Enquire"}
            <ArrowRight size={14} />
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
          priority={priority}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 280px"
          className="object-contain p-3 transition duration-500 group-hover:scale-[1.025]"
        />
        {product.featured && (
          <span className="badge badge-dark absolute left-3 top-3">House selection</span>
        )}
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <p className="font-hindi text-sm text-[#7a571e]">{product.hindiName}</p>
        <Link
          href={`/products/${product.slug}`}
          className="mt-0.5 font-display text-xl font-semibold leading-tight text-[#061322] hover:text-[#8b631f]"
        >
          {product.englishName}
        </Link>
        <p className="mt-1.5 line-clamp-2 text-[0.78rem] leading-5 text-[#6f6657]">
          {product.shortDescription}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {product.productType && (
            <span className="badge badge-gold !text-[0.6rem]">{productTypeLabels[product.productType]}</span>
          )}
          {variants.length > 0 && (
            <span className={cn("badge !text-[0.6rem]", inStock ? "badge-success" : "badge-danger")}>
              {inStock ? "In stock" : "Out of stock"}
            </span>
          )}
          {displayVariant && (
            <span className="text-[0.66rem] text-[#7d7260]">
              {hasMultipleVariants
                ? `${variants.length} pack sizes`
                : inStock
                  ? `${displayVariant.packLabel} · ${displayVariant.availableStock} available`
                  : displayVariant.packLabel}
            </span>
          )}
        </div>
        <div className="mt-auto space-y-2.5 pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            {displayVariant ? (
              <>
                <p className="font-display text-xl font-semibold leading-none text-[#061322]">
                  {hasMixedPrices && minPrice !== null
                    ? `From ${formatINR(minPrice)}`
                    : formatINR(displayVariant.pricePaise)}
                </p>
                {displayVariant.mrpPaise > displayVariant.pricePaise && !hasMixedPrices && (
                  <p className="text-[0.65rem] text-[#7d7260] line-through">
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
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/products/${product.slug}`} className="btn-outline-dark btn-sm flex-1">
              View Product
            </Link>
            {hasMultipleVariants ? (
              <Link href={`/products/${product.slug}`} className="btn-gold btn-sm flex-1">
                Select Options
              </Link>
            ) : eligibleVariants.length === 1 ? (
              <AddToCartButton product={product} variant={eligibleVariants[0]} className="flex-1" />
            ) : null}
          </div>
        </div>
      </div>
    </article>
  );
}
