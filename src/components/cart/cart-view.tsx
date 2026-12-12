"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import type { CartSyncEntry } from "@/app/api/cart/sync/route";
import { CouponPanel } from "@/components/cart/coupon-panel";
import { useHydrated } from "@/hooks/use-hydrated";
import { fetchServerCartQuote } from "@/lib/commerce/quote-client";
import { inferIndianStateFromPin, isValidIndianPin } from "@/lib/commerce/shipping";
import type { CartQuote } from "@/lib/types";
import { formatINR } from "@/lib/utils";
import { useCartStore } from "@/store/cart-store";

export function CartView() {
  const hydrated = useHydrated();
  const items = useCartStore((state) => state.items);
  const appliedCoupon = useCartStore((state) => state.couponCode);
  const shippingPinCode = useCartStore((state) => state.shippingPinCode);
  const shippingState = useCartStore((state) => state.shippingState);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const removeItem = useCartStore((state) => state.removeItem);
  const setCouponCode = useCartStore((state) => state.setCouponCode);
  const clearCoupon = useCartStore((state) => state.clearCoupon);
  const setShippingLocation = useCartStore((state) => state.setShippingLocation);
  const clearShippingLocation = useCartStore((state) => state.clearShippingLocation);
  const syncItems = useCartStore((state) => state.syncItems);
  const clear = useCartStore((state) => state.clear);
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [couponError, setCouponError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [pinInput, setPinInput] = useState<string | null>(null);
  const [pinInputError, setPinInputError] = useState("");
  const [syncMap, setSyncMap] = useState<Record<string, CartSyncEntry>>({});
  const [priceNotice, setPriceNotice] = useState(false);
  const effectivePinInput = pinInput ?? shippingPinCode ?? "";

  const localSubtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0),
    [items],
  );
  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  const signature = items.map((item) => `${item.variantId}:${item.quantity}`).join("|");

  useEffect(() => {
    if (!hydrated || items.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setQuoting(true);
      try {
        const [syncRes, quoteResult] = await Promise.all([
          fetch("/api/cart/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              items: items.map((item) => ({
                variantId: item.variantId,
                quantity: item.quantity,
                unitPricePaise: item.unitPricePaise,
              })),
            }),
          }).catch(() => null),
          fetchServerCartQuote({
            items: items.map((item) => ({
              variantId: item.variantId,
              quantity: item.quantity,
            })),
            couponCode: appliedCoupon,
            postalCode: shippingPinCode,
            state: shippingState,
          }),
        ]);

        if (cancelled) return;

        if (syncRes?.ok) {
          const syncData = (await syncRes.json()) as { entries?: CartSyncEntry[] };
          if (!cancelled && Array.isArray(syncData.entries)) {
            const nextMap: Record<string, CartSyncEntry> = {};
            let anyPriceChanged = false;
            for (const entry of syncData.entries) {
              nextMap[entry.variantId] = entry;
              if (entry.priceChanged && entry.available) anyPriceChanged = true;
            }
            setSyncMap(nextMap);
            if (anyPriceChanged) setPriceNotice(true);
            syncItems(
              syncData.entries.map((entry) => ({
                variantId: entry.variantId,
                unitPricePaise: entry.unitPricePaise,
                mrpPaise: entry.mrpPaise,
                maxQuantity: entry.availableStock,
              })),
            );
          }
        }

        setQuote(quoteResult.quote);
        setCouponError(quoteResult.couponError);
        setQuoteError(quoteResult.quoteError);
      } catch {
        if (!cancelled) {
          setQuote(null);
          setQuoteError("We could not reach the pricing service. Please try again.");
        }
      } finally {
        if (!cancelled) setQuoting(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, hydrated, appliedCoupon, shippingPinCode, shippingState]);

  function handlePinEstimate(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = effectivePinInput.replace(/\D/g, "").slice(0, 6);
    if (!isValidIndianPin(cleaned)) {
      setPinInputError("Enter a valid six-digit Indian PIN code.");
      return;
    }
    setPinInputError("");
    setPinInput(cleaned);
    setShippingLocation(cleaned, inferIndianStateFromPin(cleaned));
  }

  function handleClearPinEstimate() {
    setPinInput("");
    setPinInputError("");
    clearShippingLocation();
  }

  async function handleApplyCoupon(code: string) {
    if (!code) {
      setCouponError("Enter a coupon code.");
      return;
    }
    setQuoting(true);
    try {
      const result = await fetchServerCartQuote({
        items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
        couponCode: code,
        postalCode: shippingPinCode,
        state: shippingState,
      });
      if (result.couponError) {
        setCouponError(result.couponError);
        if (result.quote) setQuote(result.quote);
        return;
      }
      if (result.quoteError || !result.quote) {
        setQuoteError(result.quoteError || "We could not price your cart.");
        return;
      }
      setQuote(result.quote);
      setCouponError("");
      setQuoteError("");
      setCouponCode(result.quote.couponCode ?? code);
    } catch {
      setQuoteError("We could not reach the pricing service. Please try again.");
    } finally {
      setQuoting(false);
    }
  }

  function handleRemoveCoupon() {
    setCouponError("");
    clearCoupon();
  }

  if (!hydrated) {
    return (
      <div className="container-page py-16">
        <div className="h-64 animate-pulse rounded-2xl border border-[#c99a42]/25 bg-[#f3e4c7]" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="container-page py-14 sm:py-20">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#c99a42]/35 bg-[#fff9ec] px-6 py-14 text-center shadow-[0_20px_55px_rgba(3,14,27,0.08)]">
          <span className="mx-auto grid h-20 w-20 place-items-center rounded-full border border-[#c99a42]/35 text-[#9b7a3f]">
            <ShoppingBag size={30} strokeWidth={1.2} />
          </span>
          <h1 className="mt-5 font-display text-4xl text-[#061322]">Your cart is waiting</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-6 text-[#5c5548]">
            Explore the Vasudhaiva collection and find a fragrance for your everyday rituals.
          </p>
          <Link href="/fragrances" className="btn-gold mt-6">
            Explore Our Fragrances <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    );
  }

  const hasBlockingIssue = items.some((item) => {
    const status = syncMap[item.variantId];
    return status && (!status.available || status.issue !== null || item.quantity > item.maxQuantity);
  });
  const shippingBlocked =
    quote?.shippingServiceable === false || quote?.shippingMinOrderMet === false;

  const totals = quote ?? {
    subtotalPaise: localSubtotal,
    discountPaise: 0,
    taxPaise: 0,
    shippingPaise: 0,
    totalPaise: localSubtotal,
    freeShippingThresholdPaise: 0,
  };

  return (
    <div className="container-page py-8 sm:py-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Your selection</p>
          <h1 className="mt-1 font-display text-[clamp(2.6rem,5vw,4rem)] leading-none text-[#061322]">
            Shopping Cart
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            {count} item{count === 1 ? "" : "s"} in your cart
          </p>
        </div>
        <button
          type="button"
          onClick={clear}
          className="text-xs font-semibold text-[#8b322b] underline-offset-4 hover:underline"
        >
          Clear cart
        </button>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.45fr_0.55fr]">
        <div className="space-y-3">
          {priceNotice && (
            <p className="flex items-start gap-2 rounded-xl border border-[#c99a42]/45 bg-[#f7ecd5] px-4 py-3 text-xs text-[#6f4d1e]" role="status">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              One or more item prices were updated to reflect the latest catalogue pricing.
            </p>
          )}
          {items.map((item) => {
            const status = syncMap[item.variantId];
            const isUnavailable = status?.issue === "unavailable";
            const isOutOfStock = status?.issue === "out_of_stock" || item.maxQuantity <= 0;
            const isInsufficient = status?.issue === "insufficient_stock" || (!isOutOfStock && item.quantity > item.maxQuantity);
            return (
            <article
              key={item.variantId}
              className="flex gap-4 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-3 sm:p-4"
            >
              <Link
                href={`/products/${item.productSlug}`}
                className="relative h-[104px] w-[88px] shrink-0 overflow-hidden rounded-lg border border-[#c99a42]/30 bg-[#f1dfbd]"
              >
                <Image src={item.image} alt={item.productName} fill sizes="88px" className="object-cover" />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-hindi text-sm text-[#7a571e]">{item.hindiName}</p>
                    <Link
                      href={`/products/${item.productSlug}`}
                      className="block truncate font-display text-xl font-semibold leading-tight text-[#061322] hover:text-[#8b631f]"
                    >
                      {item.productName}
                    </Link>
                    <p className="mt-0.5 text-[0.68rem] uppercase tracking-wider text-[#7b745f]">
                      {item.variantLabel} · {item.productType}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeItem(item.variantId)}
                    className="relative grid h-9 w-9 shrink-0 touch-manipulation place-items-center rounded-full text-[#665c4d] after:absolute after:-inset-1 after:content-[''] hover:bg-[#a33a32]/8 hover:text-[#a33a32]"
                    aria-label={`Remove ${item.productName} from cart`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
                  <div className="flex items-center rounded-full border border-[#b98b43]/45">
                    <button
                      type="button"
                      onClick={() => setQuantity(item.variantId, item.quantity - 1)}
                      className="relative grid h-9 w-9 touch-manipulation place-items-center rounded-full after:absolute after:-inset-1 after:content-[''] hover:bg-[#c99a42]/10"
                      aria-label={`Decrease quantity of ${item.productName}`}
                    >
                      <Minus size={13} />
                    </button>
                    <span className="min-w-7 text-center text-xs font-semibold" aria-live="polite">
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
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-xs text-[#8f322b]" role="alert">
                    <span>
                      {isUnavailable
                        ? "This product is no longer available."
                        : isOutOfStock
                          ? "This pack is currently out of stock."
                          : `Only ${item.maxQuantity} unit${item.maxQuantity === 1 ? "" : "s"} available in stock.`}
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
                        Remove item
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
            );
          })}
        </div>

        <aside className="h-fit rounded-xl border border-[#c99a42]/35 bg-[#f7ecd5] p-5 lg:sticky lg:top-[120px]">
          <h2 className="font-display text-2xl text-[#061322]">Order summary</h2>

          <CouponPanel
            key={appliedCoupon ?? "none"}
            inputId="coupon"
            appliedCoupon={appliedCoupon}
            discountPaise={totals.discountPaise}
            quoting={quoting}
            couponError={couponError}
            onApply={handleApplyCoupon}
            onRemove={handleRemoveCoupon}
          />
          {quoteError && (
            <p className="mt-2 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-[0.7rem] leading-5 text-[#8f322b]" role="alert">
              {quoteError}
            </p>
          )}

          <form onSubmit={handlePinEstimate} className="mt-4 border-t border-[#b98b43]/25 pt-4">
            <label htmlFor="cart-pin" className="field-label">
              Delivery PIN code estimate
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="cart-pin"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={effectivePinInput}
                onChange={(event) => {
                  setPinInput(event.target.value.replace(/\D/g, "").slice(0, 6));
                  if (pinInputError) setPinInputError("");
                }}
                placeholder="6-digit PIN"
                className="field !min-h-[38px] !rounded-lg !bg-white/80 !text-xs"
              />
              <button type="submit" className="btn-outline-dark !min-h-[38px] shrink-0 !px-3 !text-xs">
                Check
              </button>
              {shippingPinCode && (
                <button
                  type="button"
                  onClick={handleClearPinEstimate}
                  className="rounded-lg border border-[#b98b43]/35 px-2.5 text-xs text-[#6f4d1e] hover:bg-[#c99a42]/10"
                >
                  Clear
                </button>
              )}
            </div>
            {pinInputError && (
              <p className="mt-1.5 text-[0.7rem] text-[#8f322b]" role="alert">
                {pinInputError}
              </p>
            )}
            {quote?.shippingMessage && (
              <p
                className={`mt-2 flex items-start gap-1.5 text-[0.72rem] leading-4 ${
                  quote.shippingServiceable === false
                    ? "text-[#8f322b]"
                    : quote.shippingServiceable === true
                      ? "text-[#285b43]"
                      : "text-[#6c6253]"
                }`}
                role={quote.shippingServiceable === false ? "alert" : "status"}
              >
                {quote.shippingServiceable === true ? (
                  <Check size={13} className="mt-0.5 shrink-0" />
                ) : quote.shippingServiceable === false ? (
                  <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                ) : (
                  <Truck size={13} className="mt-0.5 shrink-0" />
                )}
                <span>{quote.shippingMessage}</span>
              </p>
            )}
          </form>

          {quote && quote.freeShippingThresholdPaise > 0 && quote.shippingServiceable !== false && (
            <div className="mt-3 rounded-lg border border-[#c99a42]/30 bg-white/60 px-3 py-2 text-[0.72rem]">
              {quote.shippingPaise === 0 ? (
                <p className="flex items-center gap-1.5 font-medium text-[#285b43]" role="status">
                  <Check size={13} /> You qualify for free shipping!
                </p>
              ) : (
                <>
                  <p className="text-[#5c5548]" role="status">
                    Add <strong className="text-[#061322]">{formatINR(quote.freeShippingRemainingPaise ?? 0)}</strong> more for free shipping
                  </p>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#e6d5b2]">
                    <div
                      className="h-full rounded-full bg-[#8b631f] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((quote.subtotalPaise - quote.discountPaise) / quote.freeShippingThresholdPaise) * 100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {quote && quote.shippingMinOrderMet === false && (
            <p className="mt-3 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-[0.72rem] leading-5 text-[#8f322b]" role="alert">
              Minimum order value for this delivery zone is {formatINR(quote.shippingMinOrderPaise ?? 0)}.
            </p>
          )}

          <dl className="mt-4 space-y-2 border-t border-[#b98b43]/25 pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">Subtotal</dt>
              <dd className="font-medium text-[#061322]">{formatINR(totals.subtotalPaise)}</dd>
            </div>
            {totals.discountPaise > 0 && (
              <div className="flex justify-between gap-3 text-[#2f6b4f]">
                <dt>Coupon discount{quote?.couponCode ? ` (${quote.couponCode})` : ""}</dt>
                <dd className="font-medium">−{formatINR(totals.discountPaise)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">
                Shipping
                {quote?.shippingZoneName ? ` (${quote.shippingZoneName})` : ""}
              </dt>
              <dd className="font-medium text-[#061322]">
                {quote
                  ? quote.shippingServiceable === false
                    ? "Unavailable"
                    : totals.shippingPaise === 0
                      ? "Free"
                      : formatINR(totals.shippingPaise)
                  : "At checkout"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">GST (included)</dt>
              <dd className="font-medium text-[#061322]">
                {quote ? formatINR(totals.taxPaise) : "At checkout"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-[#b98b43]/25 pt-3">
              <dt className="font-semibold text-[#061322]">Total</dt>
              <dd className="font-display text-2xl font-semibold text-[#061322]">
                {formatINR(totals.totalPaise)}
              </dd>
            </div>
          </dl>

          {hasBlockingIssue || shippingBlocked ? (
            <button type="button" disabled className="btn-gold mt-4 w-full cursor-not-allowed opacity-50">
              {hasBlockingIssue ? "Resolve Cart Issues to Checkout" : "Resolve Delivery Issues to Checkout"}
            </button>
          ) : (
            <Link href="/checkout" className="btn-gold mt-4 w-full">
              Proceed to Checkout <ArrowRight size={15} />
            </Link>
          )}

          <div className="mt-4 space-y-2 text-[0.68rem] leading-4 text-[#766b59]">
            <p className="flex items-start gap-2">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
              Totals are recalculated securely on the server before payment.
            </p>
            <p className="flex items-start gap-2">
              <Truck size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
              Shipping charges and delivery eligibility are confirmed at checkout.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
