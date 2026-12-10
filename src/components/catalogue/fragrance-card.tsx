import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AddToCartButton } from "@/components/cart/add-to-cart-button";
import { productTypeLabels } from "@/lib/site";
import type { FragranceView, ProductView } from "@/lib/types";
import { formatINR } from "@/lib/utils";
import { cn } from "@/lib/utils";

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
  const firstVariant = currentProduct?.variants[0];
  const detailHref = currentProduct ? `/products/${currentProduct.slug}` : "/fragrances";
  const formatLabel = currentProduct?.productType
    ? productTypeLabels[currentProduct.productType]
    : "Format to be announced";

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
          <Image
            src={fragrance.image}
            alt={currentProduct?.images[0]?.alt || `${fragrance.englishName} incense illustration`}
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
        {firstVariant && (
          <span
            className={cn(
              "badge !text-[0.6rem]",
              firstVariant.availableStock > 0 ? "badge-success" : "badge-danger",
            )}
          >
            {firstVariant.availableStock > 0 ? "In stock" : "Unavailable"}
          </span>
        )}
      </div>

      <div className="relative z-[1] mt-auto pt-3">
        {firstVariant ? (
          <div className="flex items-center justify-between gap-2 border-t border-[#b98b43]/22 pt-3">
            <div>
              <p className="font-display text-lg font-semibold leading-none text-[#061322]">
                {formatINR(firstVariant.pricePaise)}
              </p>
              {firstVariant.mrpPaise > firstVariant.pricePaise && (
                <p className="mt-1 text-[0.65rem] text-[#7d7260] line-through">
                  MRP {formatINR(firstVariant.mrpPaise)}
                </p>
              )}
            </div>
            <AddToCartButton product={currentProduct} variant={firstVariant} />
          </div>
        ) : (
          <Link href={detailHref} className="btn-gold btn-sm w-full">
            View Details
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
  const firstVariant = product.variants[0];
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-xl border border-[#c99a42]/35 bg-[#fffaf0] shadow-[0_10px_30px_rgba(3,14,27,0.08)] transition duration-300 hover:-translate-y-1 hover:shadow-[0_18px_42px_rgba(3,14,27,0.14)]">
      <Link href={`/products/${product.slug}`} className="relative block aspect-[4/5] overflow-hidden bg-[#f3e4c7]">
        <Image
          src={product.image}
          alt={product.images[0]?.alt || product.englishName}
          fill
          priority={priority}
          sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 280px"
          className="object-cover transition duration-500 group-hover:scale-[1.025]"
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
        <div className="mt-2 flex items-center gap-1.5">
          {product.productType && (
            <span className="badge badge-gold !text-[0.6rem]">{productTypeLabels[product.productType]}</span>
          )}
          {firstVariant && (
            <span className="text-[0.66rem] text-[#7d7260]">{firstVariant.packLabel}</span>
          )}
        </div>
        <div className="mt-auto flex items-end justify-between gap-2 pt-4">
          <div>
            {firstVariant ? (
              <>
                <p className="font-display text-xl font-semibold leading-none text-[#061322]">
                  {formatINR(firstVariant.pricePaise)}
                </p>
                <p className="mt-1 text-[0.62rem] text-[#7d7260]">Inclusive of applicable taxes</p>
              </>
            ) : (
              <p className="text-xs text-[#7d7260]">Unavailable</p>
            )}
          </div>
          {firstVariant ? (
            <AddToCartButton product={product} variant={firstVariant} />
          ) : (
            <Link href={`/products/${product.slug}`} className="btn-outline-dark btn-sm">
              Details
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
