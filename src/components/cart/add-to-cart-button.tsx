"use client";

import { useState } from "react";
import { Loader2, ShoppingBag } from "lucide-react";
import type { ProductView, ProductVariantView } from "@/lib/types";
import { useCartStore } from "@/store/cart-store";
import { useUIStore } from "@/store/ui-store";
import { cn } from "@/lib/utils";

export function AddToCartButton({
  product,
  variant,
  quantity = 1,
  className,
  label = "Add to Cart",
}: {
  product: ProductView;
  variant: ProductVariantView;
  quantity?: number;
  className?: string;
  label?: string;
}) {
  const addItem = useCartStore((state) => state.addItem);
  const openCart = useUIStore((state) => state.openCart);
  const toast = useUIStore((state) => state.toast);
  const [pending, setPending] = useState(false);

  const disabled = !variant.active || variant.availableStock < quantity || variant.pricePaise <= 0;

  function handleAdd() {
    if (disabled || pending) return;
    setPending(true);
    const result = addItem(
      {
        variantId: variant.id,
        productId: product.id,
        productSlug: product.slug,
        productName: product.englishName,
        hindiName: product.hindiName,
        variantLabel: variant.packLabel,
        image: product.image,
        unitPricePaise: variant.pricePaise,
        mrpPaise: variant.mrpPaise,
        taxRateBps: variant.taxRateBps,
        maxQuantity: variant.availableStock,
        productType: product.productType ?? "agarbatti",
      },
      quantity,
    );
    toast(result.message, result.ok ? "success" : "error");
    if (result.ok) openCart();
    setPending(false);
  }

  return (
    <button
      type="button"
      onClick={handleAdd}
      disabled={disabled || pending}
      className={cn("btn-gold btn-sm", className)}
      aria-disabled={disabled || pending}
    >
      {pending ? (
        <Loader2 size={15} className="shrink-0 animate-spin" />
      ) : (
        <ShoppingBag size={15} className="shrink-0" />
      )}
      {disabled ? "Out of Stock" : label}
    </button>
  );
}
