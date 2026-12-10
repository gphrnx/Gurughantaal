import type { CartQuote } from "@/lib/types";

export type QuoteFetchResult = {
  quote: CartQuote | null;
  couponError: string;
  quoteError: string;
};

export async function fetchServerCartQuote(params: {
  items: Array<{ variantId: string; quantity: number }>;
  couponCode: string | null;
  customerEmail?: string | null;
  postalCode?: string | null;
  state?: string | null;
}): Promise<QuoteFetchResult> {
  const email = params.customerEmail?.trim().toLowerCase() || null;
  const postalCode = params.postalCode?.trim() || null;
  const state = params.state?.trim() || null;
  const validPin = postalCode && /^[1-9][0-9]{5}$/.test(postalCode) ? postalCode : null;
  const response = await fetch("/api/cart/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items: params.items,
      couponCode: params.couponCode || null,
      ...(email ? { customerEmail: email } : {}),
      ...(validPin ? { postalCode: validPin } : {}),
      ...(state ? { state } : {}),
    }),
  });

  const data = (await response.json()) as {
    quote?: CartQuote;
    message?: string;
    code?: string;
  };

  if (response.ok && data.quote) {
    return { quote: data.quote, couponError: "", quoteError: "" };
  }

  const isCouponFailure = Boolean(params.couponCode) && (data.code?.startsWith("COUPON_") || response.status === 422);
  if (isCouponFailure) {
    // Re-quote without the invalid coupon so server-authoritative subtotal, GST, and shipping remain visible.
    try {
      const fallbackRes = await fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: params.items,
          couponCode: null,
          ...(validPin ? { postalCode: validPin } : {}),
          ...(state ? { state } : {}),
        }),
      });
      const fallbackData = (await fallbackRes.json()) as { quote?: CartQuote };
      return {
        quote: fallbackRes.ok && fallbackData.quote ? fallbackData.quote : null,
        couponError: data.message || "That coupon code is not valid.",
        quoteError: "",
      };
    } catch {
      return {
        quote: null,
        couponError: data.message || "That coupon code is not valid.",
        quoteError: "",
      };
    }
  }

  return {
    quote: null,
    couponError: "",
    quoteError: data.message || "We could not price your cart.",
  };
}
