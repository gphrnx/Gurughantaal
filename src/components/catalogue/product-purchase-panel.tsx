"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Loader2, Minus, Plus, ShieldCheck, ShoppingBag, Truck } from "lucide-react";
import type { ProductVariantView, ProductView } from "@/lib/types";
import { formatINR, cn } from "@/lib/utils";
import { useCartStore } from "@/store/cart-store";
import { useUIStore } from "@/store/ui-store";

export function ProductPurchasePanel({ product }: { product: ProductView }) {
  const router = useRouter();
  const addItem = useCartStore((state) => state.addItem);
  const openCart = useUIStore((state) => state.openCart);
  const toast = useUIStore((state) => state.toast);
  const [variantId, setVariantId] = useState(
    product.variants.find((entry) => entry.availableStock > 0)?.id ?? product.variants[0]?.id ?? "",
  );
  const [quantity, setQuantity] = useState(1);
  const [buying, setBuying] = useState(false);
  const [pin, setPin] = useState("");
  const [pinState, setPinState] = useState<"idle" | "loading" | "done">("idle");
  const [pinMessage, setPinMessage] = useState("");

  const variant = useMemo(
    () => product.variants.find((entry) => entry.id === variantId) ?? product.variants[0],
    [product.variants, variantId],
  );

  const discount = variant && variant.mrpPaise > variant.pricePaise
    ? Math.round(((variant.mrpPaise - variant.pricePaise) / variant.mrpPaise) * 100)
    : 0;

  function addToCart(quantityToAdd = quantity, shouldOpenCart = true) {
    if (!variant) return false;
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
      quantityToAdd,
    );
    toast(result.message, result.ok ? "success" : "error");
    if (result.ok && shouldOpenCart) openCart();
    return result.ok;
  }

  function buyNow() {
    if (!variant || buying) return;
    setBuying(true);
    const ok = addToCart(quantity, false);
    if (ok) router.push("/checkout");
    setBuying(false);
  }

  async function checkPin(event: React.FormEvent) {
    event.preventDefault();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      setPinState("done");
      setPinMessage("Enter a valid six-digit Indian PIN code.");
      return;
    }
    setPinState("loading");
    try {
      const response = await fetch("/api/shipping/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinCode: pin, variantId: variant?.id }),
      });
      const data = (await response.json()) as { message?: string };
      setPinMessage(data.message || "Delivery information is not available for this PIN code.");
      setPinState("done");
    } catch {
      setPinMessage("We could not check this PIN code. Please try again.");
      setPinState("done");
    }
  }

  if (!variant) {
    const enquiryHref = `/contact?type=product&fragrance=${encodeURIComponent(product.englishName)}`;
    return (
      <div className="mt-6 rounded-xl border border-[#c99a42]/35 bg-[#f7ecd5] p-5">
        <p className="eyebrow text-[#8b631f]">
          {product.isPreview ? "Collection preview" : "Availability"}
        </p>
        <h2 className="mt-1 font-display text-2xl text-[#061322]">
          {product.isPreview ? "Product details are being finalised" : "Currently unavailable"}
        </h2>
        <p className="mt-2 text-sm leading-6 text-[#5c5548]">
          {product.isPreview
            ? "This fragrance is part of the Vasudhaiva collection preview. Pricing, pack sizes and availability will appear here once they have been configured by our team."
            : "No active pack sizes are currently available for this product. Please enquire with our team for upcoming restock or bulk availability."}
        </p>
        <Link href={enquiryHref} className="btn-outline-dark mt-4">
          Enquire About This Fragrance
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <p className="font-display text-4xl font-semibold leading-none text-[#061322]">
          {formatINR(variant.pricePaise)}
        </p>
        {variant.mrpPaise > variant.pricePaise && (
          <>
            <p className="pb-1 text-sm text-[#877d6c] line-through">MRP {formatINR(variant.mrpPaise)}</p>
            <span className="badge badge-success mb-1">{discount}% off</span>
          </>
        )}
      </div>
      <p className="mt-1 text-[0.7rem] text-[#756b5b]">
        Inclusive of applicable taxes. Final taxes and shipping are confirmed at checkout.
      </p>

      {product.variants.length > 1 ? (
        <fieldset className="mt-6">
          <legend className="text-xs font-semibold uppercase tracking-[0.12em] text-[#5c5548]">
            Pack size
          </legend>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {product.variants.map((option) => (
              <VariantOption
                key={option.id}
                variant={option}
                selected={option.id === variant.id}
                onSelect={() => {
                  setVariantId(option.id);
                  setQuantity(1);
                }}
              />
            ))}
          </div>
        </fieldset>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-[#5c5548]">
          <span className="font-semibold uppercase tracking-[0.12em]">Pack size:</span>
          <span className="rounded-full border border-[#c99a42]/35 bg-[#fffaf0] px-3 py-1 font-medium text-[#061322]">
            {variant.packLabel}
          </span>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <div className="flex min-h-12 items-center rounded-full border border-[#b98b43]/50 bg-[#fffaf0]">
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.max(1, value - 1))}
            disabled={quantity <= 1}
            className="grid h-12 w-11 place-items-center rounded-full hover:bg-[#c99a42]/10 disabled:opacity-35"
            aria-label="Decrease quantity"
          >
            <Minus size={15} />
          </button>
          <span className="min-w-8 text-center text-sm font-semibold" aria-live="polite">
            {quantity}
          </span>
          <button
            type="button"
            onClick={() => setQuantity((value) => Math.min(variant.availableStock, value + 1))}
            disabled={quantity >= variant.availableStock}
            className="grid h-12 w-11 place-items-center rounded-full hover:bg-[#c99a42]/10 disabled:opacity-35"
            aria-label="Increase quantity"
          >
            <Plus size={15} />
          </button>
        </div>
        <p
          className={cn(
            "text-xs font-medium",
            variant.availableStock > 0 ? "text-[#2f6b4f]" : "text-[#a33a32]",
          )}
        >
          {variant.availableStock > 0
            ? `In stock · ${variant.availableStock} available`
            : "Currently unavailable"}
        </p>
      </div>

      <div className="mt-5 grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => addToCart()}
          disabled={variant.availableStock <= 0}
          className="btn-gold w-full"
        >
          <ShoppingBag size={17} />
          Add to Cart
        </button>
        <button
          type="button"
          onClick={buyNow}
          disabled={variant.availableStock <= 0 || buying}
          className="btn-dark w-full"
        >
          {buying ? <Loader2 size={17} className="animate-spin" /> : null}
          Buy Now
        </button>
      </div>

      <div className="mt-5 grid gap-2.5 rounded-xl border border-[#c99a42]/25 bg-[#f9f0dd] p-4 text-[0.76rem] text-[#5c5548] sm:grid-cols-2">
        <span className="flex items-start gap-2">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
          Secure payment via Razorpay
        </span>
        <span className="flex items-start gap-2">
          <Truck size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
          Shipping calculated at checkout
        </span>
      </div>

      <form onSubmit={checkPin} className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#fffaf0]/65 p-4">
        <label htmlFor="pin-check" className="text-xs font-semibold uppercase tracking-[0.1em] text-[#5c5548]">
          Check delivery PIN code
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="pin-check"
            type="text"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="6-digit PIN"
            className="field !min-h-[42px] !rounded-lg !bg-white/65"
          />
          <button type="submit" className="btn-outline-dark shrink-0" disabled={pinState === "loading"}>
            {pinState === "loading" ? <Loader2 size={16} className="animate-spin" /> : "Check"}
          </button>
        </div>
        {pinState === "done" && (
          <p className="mt-2 flex items-start gap-2 text-xs leading-5 text-[#5c5548]" role="status">
            <Check size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
            {pinMessage}
          </p>
        )}
      </form>
    </div>
  );
}

function VariantOption({
  variant,
  selected,
  onSelect,
}: {
  variant: ProductVariantView;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "rounded-lg border px-4 py-3 text-left transition",
        selected
          ? "border-[#8b631f] bg-[#f7ecd5] ring-2 ring-[#c99a42]/20"
          : "border-[#c99a42]/35 bg-[#fffaf0] hover:border-[#c99a42]",
        variant.availableStock <= 0 && "opacity-50",
      )}
      disabled={variant.availableStock <= 0}
    >
      <span className="block text-sm font-semibold text-[#061322]">{variant.packLabel}</span>
      <span className="mt-0.5 block text-[0.68rem] text-[#756b5b]">
        {variant.netQuantity || `${variant.weightGrams ?? "—"} g`} · {formatINR(variant.pricePaise)}
      </span>
    </button>
  );
}
