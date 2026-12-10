"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import type { CartSyncEntry } from "@/app/api/cart/sync/route";
import { OverlayPanel } from "@/components/ui/overlay-panel";
import { useCartStore } from "@/store/cart-store";
import { useUIStore } from "@/store/ui-store";
import { formatINR } from "@/lib/utils";

export function CartDrawer() {
  const cartOpen = useUIStore((state) => state.cartOpen);
  const closeCart = useUIStore((state) => state.closeCart);
  const items = useCartStore((state) => state.items);
  const couponCode = useCartStore((state) => state.couponCode);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const syncItems = useCartStore((state) => state.syncItems);
  const [syncMap, setSyncMap] = useState<Record<string, CartSyncEntry>>({});
  const [priceNotice, setPriceNotice] = useState(false);

  const signature = items.map((item) => `${item.variantId}:${item.quantity}`).join("|");

  useEffect(() => {
    if (!cartOpen || items.length === 0) return;
    let cancelled = false;
    async function refreshCart() {
      try {
        const res = await fetch("/api/cart/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: items.map((item) => ({
              variantId: item.variantId,
              quantity: item.quantity,
              unitPricePaise: item.unitPricePaise,
            })),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { entries?: CartSyncEntry[] };
        if (cancelled || !Array.isArray(data.entries)) return;
        const nextMap: Record<string, CartSyncEntry> = {};
        let anyPriceChanged = false;
        for (const entry of data.entries) {
          nextMap[entry.variantId] = entry;
          if (entry.priceChanged && entry.available) anyPriceChanged = true;
        }
        setSyncMap(nextMap);
        if (anyPriceChanged) setPriceNotice(true);
        syncItems(
          data.entries.map((entry) => ({
            variantId: entry.variantId,
            unitPricePaise: entry.unitPricePaise,
            mrpPaise: entry.mrpPaise,
            maxQuantity: entry.availableStock,
          })),
        );
      } catch {
        // Silent fallback to cached cart state
      }
    }
    void refreshCart();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartOpen, signature]);

  const hasBlockingIssue = items.some((item) => {
    const status = syncMap[item.variantId];
    return status && (!status.available || status.issue !== null || item.quantity > item.maxQuantity);
  });

  const subtotal = items.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0);
  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <OverlayPanel open={cartOpen} onClose={closeCart} title="Shopping cart" position="right">
      <div className="flex h-full flex-col">
        <div className="border-b border-[#c99a42]/30 px-6 pb-5 pr-16 pt-7">
          <p className="eyebrow text-[#8b631f]">Your selection</p>
          <h2 className="mt-1.5 font-display text-3xl text-[#061322]">
            Shopping Cart <span className="text-xl text-[#7b745f]">({count})</span>
          </h2>
        </div>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
            <span className="grid h-20 w-20 place-items-center rounded-full border border-[#c99a42]/35 bg-white/40 text-[#9b7a3f]">
              <ShoppingBag size={30} strokeWidth={1.2} />
            </span>
            <h3 className="mt-5 font-display text-2xl text-[#061322]">Your cart is waiting</h3>
            <p className="mt-2 max-w-xs text-sm leading-6 text-[#5c5548]">
              Explore the Vasudhaiva fragrance collection and find a ritual that belongs to you.
            </p>
            <Link href="/fragrances" onClick={closeCart} className="btn-gold mt-6">
              Explore Our Fragrances
            </Link>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-4">
              {priceNotice && (
                <p className="mb-3 flex items-start gap-2 rounded-lg border border-[#c99a42]/45 bg-[#f7ecd5] px-3 py-2 text-[0.72rem] text-[#6f4d1e]" role="status">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  Product pricing was updated to match the latest catalogue.
                </p>
              )}
              <ul className="divide-y divide-[#b98b43]/18">
                {items.map((item) => {
                  const status = syncMap[item.variantId];
                  const isUnavailable = status?.issue === "unavailable";
                  const isOutOfStock = status?.issue === "out_of_stock" || item.maxQuantity <= 0;
                  const isInsufficient = status?.issue === "insufficient_stock" || (!isOutOfStock && item.quantity > item.maxQuantity);
                  return (
                  <li key={item.variantId} className="flex gap-4 py-4">
                    <Link
                      href={`/products/${item.productSlug}`}
                      onClick={closeCart}
                      className="relative h-[86px] w-[74px] shrink-0 overflow-hidden rounded-lg border border-[#c99a42]/35 bg-[#f1dfbd]"
                    >
                      <Image
                        src={item.image}
                        alt={item.productName}
                        fill
                        sizes="74px"
                        className="object-cover"
                      />
                    </Link>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-hindi text-sm text-[#6f4d1e]">{item.hindiName}</p>
                          <Link
                            href={`/products/${item.productSlug}`}
                            onClick={closeCart}
                            className="block truncate font-display text-lg font-semibold leading-tight text-[#061322] hover:text-[#8b631f]"
                          >
                            {item.productName}
                          </Link>
                          <p className="mt-0.5 text-[0.7rem] uppercase tracking-wider text-[#7b745f]">
                            {item.variantLabel} · {item.productType}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.variantId)}
                          className="relative grid h-9 w-9 shrink-0 touch-manipulation place-items-center rounded-full text-[#7b745f] after:absolute after:-inset-1 after:content-[''] hover:bg-[#a33a32]/8 hover:text-[#a33a32]"
                          aria-label={`Remove ${item.productName} from cart`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div className="flex items-center rounded-full border border-[#b98b43]/45">
                          <button
                            type="button"
                            onClick={() => setQuantity(item.variantId, item.quantity - 1)}
                            className="relative grid h-9 w-9 touch-manipulation place-items-center rounded-full after:absolute after:-inset-1 after:content-[''] hover:bg-[#c99a42]/10"
                            aria-label={`Decrease quantity of ${item.productName}`}
                          >
                            <Minus size={13} />
                          </button>
                          <span className="min-w-6 text-center text-xs font-semibold" aria-live="polite">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => setQuantity(item.variantId, item.quantity + 1)}
                            disabled={item.quantity >= item.maxQuantity || isUnavailable || isOutOfStock}
                            className="relative grid h-9 w-9 touch-manipulation place-items-center rounded-full after:absolute after:-inset-1 after:content-[''] hover:bg-[#c99a42]/10 disabled:cursor-not-allowed disabled:opacity-35"
                            aria-label={`Increase quantity of ${item.productName}`}
                          >
                            <Plus size={13} />
                          </button>
                        </div>
                        <div className="flex items-baseline gap-2">
                          {item.mrpPaise > item.unitPricePaise && (
                            <p className="text-xs text-[#7d7260] line-through">
                              {formatINR(item.mrpPaise * item.quantity)}
                            </p>
                          )}
                          <p className="text-sm font-semibold text-[#061322]">
                            {formatINR(item.unitPricePaise * item.quantity)}
                          </p>
                        </div>
                      </div>
                      {(isUnavailable || isOutOfStock || isInsufficient) && (
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#a33a32]/8 px-2.5 py-1.5 text-[0.68rem] text-[#8f322b]" role="alert">
                          <span>
                            {isUnavailable
                              ? "No longer available."
                              : isOutOfStock
                                ? "Out of stock."
                                : `Only ${item.maxQuantity} left in stock.`}
                          </span>
                          {isInsufficient && item.maxQuantity > 0 ? (
                            <button
                              type="button"
                              onClick={() => setQuantity(item.variantId, item.maxQuantity)}
                              className="font-semibold underline"
                            >
                              Adjust to {item.maxQuantity}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeItem(item.variantId)}
                              className="font-semibold underline"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                  );
                })}
              </ul>
            </div>

            <div className="border-t border-[#c99a42]/30 bg-[#f7ead1] px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium text-[#5c5548]">Estimated subtotal</span>
                <span className="font-display text-2xl font-semibold text-[#061322]">
                  {formatINR(subtotal)}
                </span>
              </div>
              <p className="mt-1 text-[0.68rem] leading-4 text-[#766b59]">
                {couponCode
                  ? `Coupon ${couponCode} is applied — view cart or checkout for your final discounted total.`
                  : "GST is included in product prices. Final discounts and shipping are confirmed on the server."}
              </p>
              {hasBlockingIssue ? (
                <button type="button" disabled className="btn-gold mt-4 w-full cursor-not-allowed opacity-50">
                  Resolve Cart Issues to Checkout
                </button>
              ) : (
                <Link href="/checkout" onClick={closeCart} className="btn-gold mt-4 w-full">
                  Proceed to Checkout
                </Link>
              )}
              <Link href="/cart" onClick={closeCart} className="btn-outline-dark mt-2 w-full">
                View Full Cart
              </Link>
            </div>
          </>
        )}
      </div>
    </OverlayPanel>
  );
}
