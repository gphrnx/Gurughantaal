"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CreditCard,
  Loader2,
  Lock,
  ShieldCheck,
  ShoppingBag,
  Tag,
} from "lucide-react";
import { useHydrated } from "@/hooks/use-hydrated";
import { indianStates } from "@/lib/indian-states";
import type { CartQuote } from "@/lib/types";
import { formatINR } from "@/lib/utils";
import {
  checkoutFormSchema,
  type CheckoutFormInput,
  type CheckoutFormValues,
} from "@/lib/validation/checkout";
import { useCartStore } from "@/store/cart-store";

type CheckoutResponse = {
  ok?: boolean;
  code?: string;
  message?: string;
  currentTotalPaise?: number;
  orderNumber?: string;
  accessToken?: string;
  amountPaise?: number;
  razorpayOrderId?: string;
  keyId?: string | null;
  prefill?: { name: string; email: string; contact: string };
};

type RazorpayHandlerResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

function loadRazorpayScript() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) return resolve(true);
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function CheckoutForm({
  paymentsEnabled,
  storeReady,
}: {
  paymentsEnabled: boolean;
  storeReady: boolean;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const items = useCartStore((state) => state.items);
  const clearCart = useCartStore((state) => state.clear);
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [quoteRefreshTick, setQuoteRefreshTick] = useState(0);
  const [coupon, setCoupon] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [pendingOrder, setPendingOrder] = useState<{ number: string; token: string } | null>(null);
  const [paying, setPaying] = useState(false);
  const [checkoutOpKey, setCheckoutOpKey] = useState(() => `co_${crypto.randomUUID()}`);
  const [guestSessionId] = useState(() => {
    if (typeof window === "undefined") return `gs_${crypto.randomUUID()}`;
    const existing = window.sessionStorage.getItem("vasudhaiva-guest-session");
    if (existing && existing.length >= 16) return existing;
    const created = `gs_${crypto.randomUUID()}`;
    window.sessionStorage.setItem("vasudhaiva-guest-session", created);
    return created;
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CheckoutFormValues, unknown, CheckoutFormInput>({
    resolver: zodResolver(checkoutFormSchema),
    defaultValues: {
      customerName: "",
      customerEmail: "",
      customerPhone: "",
      note: "",
      address: {
        fullName: "",
        phone: "",
        email: "",
        line1: "",
        line2: "",
        landmark: "",
        city: "",
        state: "",
        postalCode: "",
      },
      consent: false as true,
    },
  });

  const signature = items.map((item) => `${item.variantId}:${item.quantity}`).join("|");

  useEffect(() => {
    if (!hydrated || items.length === 0 || !storeReady) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) setQuoting(true);
    }, 0);
    fetch("/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
        couponCode: coupon.trim() || null,
      }),
    })
      .then(async (response) => {
        const data = (await response.json()) as { quote?: CartQuote; message?: string };
        if (cancelled) return;
        if (!response.ok || !data.quote) {
          setQuote(null);
          setQuoteError(data.message || "We could not price your cart.");
          return;
        }
        setQuote(data.quote);
        setQuoteError("");
      })
      .catch(() => {
        if (!cancelled) {
          setQuote(null);
          setQuoteError("We could not reach the pricing service. Please try again.");
        }
      })
      .finally(() => {
        if (!cancelled) setQuoting(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, hydrated, coupon, storeReady, quoteRefreshTick]);

  const localSubtotal = useMemo(
    () => items.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0),
    [items],
  );

  async function openRazorpay(payload: CheckoutResponse) {
    if (
      !payload.orderNumber ||
      !payload.accessToken ||
      !payload.razorpayOrderId ||
      !payload.keyId ||
      !payload.amountPaise
    ) {
      setSubmitError("The payment session was incomplete. Please try again.");
      return;
    }

    const order = { number: payload.orderNumber, token: payload.accessToken };
    setPendingOrder(order);
    window.localStorage.setItem(`vasudhaiva-order-${order.number}`, order.token);

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setSubmitError(
        "The secure payment window could not load. Your order is saved — open it to retry payment.",
      );
      return;
    }

    setPaying(true);
    const instance = new window.Razorpay({
      key: payload.keyId,
      amount: payload.amountPaise,
      currency: "INR",
      name: "Vasudhaiva",
      description: `Order ${order.number}`,
      order_id: payload.razorpayOrderId,
      prefill: payload.prefill,
      notes: { order_number: order.number },
      theme: { color: "#8b631f" },
      handler: async (response: RazorpayHandlerResponse) => {
        try {
          const verifyResponse = await fetch("/api/payments/razorpay/verify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              orderNumber: order.number,
              accessToken: order.token,
            }),
          });
          const verifyData = (await verifyResponse.json()) as {
            ok?: boolean;
            message?: string;
            status?: string;
            confirmed?: boolean;
            reconciliationRequired?: boolean;
          };
          if (verifyData.status === "pending_verification") {
            setSubmitError(
              verifyData.message ||
                "Your payment is authorized and awaiting confirmation. Please do not pay again.",
            );
            return;
          }
          if (!verifyResponse.ok || verifyData.status !== "paid") {
            setSubmitError(
              verifyData.message ||
                "We could not verify the payment. If money was debited, please contact support with your order number.",
            );
            return;
          }
          clearCart();
          router.push(`/orders/${order.number}?token=${encodeURIComponent(order.token)}`);
        } catch {
          setSubmitError(
            "The payment result could not be confirmed. Please open your order or contact support with the order number.",
          );
        } finally {
          setPaying(false);
        }
      },
      modal: {
        ondismiss: () => {
          setPaying(false);
          setSubmitError(
            "Payment was not completed. Your order is saved and stock is held briefly while you retry.",
          );
        },
      },
    });
    instance.on("payment.failed", () => {
      setPaying(false);
      setSubmitError("The payment attempt failed. No successful charge was confirmed.");
    });
    instance.open();
  }

  async function onSubmit(values: CheckoutFormInput) {
    setSubmitError("");
    if (!paymentsEnabled || !storeReady) return;
    if (items.length === 0) return;

    const idempotencyKey = checkoutOpKey;
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
          couponCode: coupon.trim() || null,
          idempotencyKey,
          guestSessionId,
          expectedTotalPaise: quote?.totalPaise ?? null,
        }),
      });
      const data = (await response.json()) as CheckoutResponse;
      if (!response.ok) {
        if (data.code === "QUOTE_CHANGED") {
          setQuoteRefreshTick((tick) => tick + 1);
          setCheckoutOpKey(`co_${crypto.randomUUID()}`);
          setSubmitError(
            data.message ||
              "Your order total changed before payment. Please review the updated summary and confirm.",
          );
          return;
        }
        if (data.code === "IDEMPOTENCY_CONFLICT" || data.code === "ORDER_EXPIRED") {
          setCheckoutOpKey(`co_${crypto.randomUUID()}`);
        }
        setSubmitError(data.message || "We could not create your order. Please try again.");
        return;
      }
      await openRazorpay(data);
    } catch {
      setSubmitError("Network error. Please check your connection and try again.");
    }
  }

  if (!hydrated) {
    return (
      <div className="container-page py-16">
        <div className="h-72 animate-pulse rounded-2xl border border-[#c99a42]/25 bg-[#f3e4c7]" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="container-page py-16 text-center">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-[#c99a42]/35 text-[#9b7a3f]">
          <ShoppingBag size={26} />
        </span>
        <h1 className="mt-4 font-display text-4xl text-[#061322]">Your cart is empty</h1>
        <p className="mt-2 text-sm text-[#5c5548]">Add a fragrance before starting checkout.</p>
        <Link href="/fragrances" className="btn-gold mt-5">
          Explore Our Fragrances
        </Link>
      </div>
    );
  }

  const total = quote?.totalPaise ?? localSubtotal;
  const disabled = !paymentsEnabled || !storeReady || quoting || !quote;

  return (
    <div className="container-page py-8 sm:py-12">
      <Link href="/cart" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36] hover:text-[#061322]">
        <ArrowLeft size={14} /> Back to cart
      </Link>
      <div className="mt-3">
        <p className="eyebrow text-[#8b631f]">Secure checkout</p>
        <h1 className="mt-1 font-display text-[clamp(2.6rem,5vw,4rem)] leading-none text-[#061322]">
          Complete Your Order
        </h1>
      </div>

      {!storeReady && (
        <Notice tone="warning">
          The store database is not configured in this environment, so checkout cannot be
          completed. This page is a preview of the checkout experience.
        </Notice>
      )}
      {storeReady && !paymentsEnabled && (
        <Notice tone="warning">
          Online payments are not enabled yet. No order can be placed and no payment can be
          taken. Please contact us if you would like to enquire about an order.
        </Notice>
      )}
      {submitError && <Notice tone="error">{submitError}</Notice>}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-5">
          <fieldset className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <legend className="px-1 font-display text-2xl text-[#061322]">Contact details</legend>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Full name" error={errors.customerName?.message} htmlFor="customerName">
                <input id="customerName" autoComplete="name" className="field" {...register("customerName")} />
              </Field>
              <Field label="Email" error={errors.customerEmail?.message} htmlFor="customerEmail">
                <input id="customerEmail" type="email" inputMode="email" autoComplete="email" className="field" {...register("customerEmail")} />
              </Field>
              <Field label="Mobile number" error={errors.customerPhone?.message} htmlFor="customerPhone">
                <input id="customerPhone" type="tel" inputMode="tel" autoComplete="tel" className="field" {...register("customerPhone")} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <legend className="px-1 font-display text-2xl text-[#061322]">Delivery address</legend>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Recipient name" error={errors.address?.fullName?.message} htmlFor="fullName">
                <input id="fullName" autoComplete="shipping name" className="field" {...register("address.fullName")} />
              </Field>
              <Field label="Recipient phone" error={errors.address?.phone?.message} htmlFor="addressPhone">
                <input id="addressPhone" type="tel" inputMode="tel" autoComplete="shipping tel" className="field" {...register("address.phone")} />
              </Field>
              <Field label="Email" error={errors.address?.email?.message} htmlFor="addressEmail" className="sm:col-span-2">
                <input id="addressEmail" type="email" inputMode="email" autoComplete="shipping email" className="field" {...register("address.email")} />
              </Field>
              <Field label="Address line 1" error={errors.address?.line1?.message} htmlFor="line1" className="sm:col-span-2">
                <input id="line1" autoComplete="shipping address-line1" className="field" {...register("address.line1")} />
              </Field>
              <Field label="Address line 2 (optional)" error={errors.address?.line2?.message} htmlFor="line2" className="sm:col-span-2">
                <input id="line2" autoComplete="shipping address-line2" className="field" {...register("address.line2")} />
              </Field>
              <Field label="Landmark (optional)" error={errors.address?.landmark?.message} htmlFor="landmark">
                <input id="landmark" className="field" {...register("address.landmark")} />
              </Field>
              <Field label="PIN code" error={errors.address?.postalCode?.message} htmlFor="postalCode">
                <input
                  id="postalCode"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="shipping postal-code"
                  className="field"
                  {...register("address.postalCode")}
                />
              </Field>
              <Field label="City" error={errors.address?.city?.message} htmlFor="city">
                <input id="city" autoComplete="shipping address-level2" className="field" {...register("address.city")} />
              </Field>
              <Field label="State" error={errors.address?.state?.message} htmlFor="state">
                <select id="state" autoComplete="shipping address-level1" className="field" {...register("address.state")}>
                  <option value="">Select state</option>
                  {indianStates.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Order note (optional)" error={errors.note?.message} htmlFor="note" className="sm:col-span-2">
                <textarea id="note" rows={3} className="field resize-y" {...register("note")} />
              </Field>
            </div>
          </fieldset>

          <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <label className="flex cursor-pointer items-start gap-3 text-[0.75rem] leading-5 text-[#5c5548]">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b631f]" {...register("consent")} />
              <span>
                I agree to the{" "}
                <Link href="/policies/terms" target="_blank" className="link-gold">
                  terms &amp; conditions
                </Link>
                ,{" "}
                <Link href="/policies/privacy" target="_blank" className="link-gold">
                  privacy policy
                </Link>
                ,{" "}
                <Link href="/policies/shipping" target="_blank" className="link-gold">
                  shipping policy
                </Link>{" "}
                and{" "}
                <Link href="/policies/returns" target="_blank" className="link-gold">
                  return &amp; refund policy
                </Link>
                .
              </span>
            </label>
            {errors.consent && <p className="field-error mt-2">{errors.consent.message}</p>}
          </div>
        </div>

        <aside className="h-fit rounded-xl border border-[#c99a42]/35 bg-[#f7ecd5] p-5 lg:sticky lg:top-[120px]">
          <h2 className="font-display text-2xl text-[#061322]">Your order</h2>
          <ul className="mt-3 divide-y divide-[#b98b43]/18">
            {items.map((item) => (
              <li key={item.variantId} className="flex justify-between gap-3 py-2.5 text-[0.78rem]">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-[#061322]">{item.productName}</span>
                  <span className="text-[#756b5b]">
                    {item.variantLabel} × {item.quantity}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-[#061322]">
                  {formatINR(item.unitPricePaise * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <label htmlFor="checkout-coupon" className="mt-4 block text-[0.7rem] font-semibold uppercase tracking-[0.1em] text-[#5c5548]">
            Coupon code
          </label>
          <div className="relative mt-1.5">
            <Tag size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input
              id="checkout-coupon"
              value={coupon}
              onChange={(event) => setCoupon(event.target.value.toUpperCase())}
              placeholder="Enter code"
              className="field !min-h-[42px] !rounded-lg !bg-white/70 !pl-9 text-sm"
            />
          </div>
          {quoting && (
            <p className="mt-2 flex items-center gap-1.5 text-[0.68rem] text-[#766b59]">
              <Loader2 size={12} className="animate-spin" /> Updating totals…
            </p>
          )}
          {quoteError && (
            <p className="mt-2 rounded-lg bg-[#a33a32]/8 px-3 py-2 text-[0.7rem] leading-5 text-[#8f322b]" role="alert">
              {quoteError}
            </p>
          )}

          <dl className="mt-4 space-y-2 border-t border-[#b98b43]/25 pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">Subtotal</dt>
              <dd className="font-medium text-[#061322]">{formatINR(quote?.subtotalPaise ?? localSubtotal)}</dd>
            </div>
            {quote && quote.discountPaise > 0 && (
              <div className="flex justify-between gap-3 text-[#2f6b4f]">
                <dt>Coupon discount</dt>
                <dd className="font-medium">−{formatINR(quote.discountPaise)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">Shipping</dt>
              <dd className="font-medium text-[#061322]">
                {quote ? (quote.shippingPaise === 0 ? "Free" : formatINR(quote.shippingPaise)) : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">Tax (included)</dt>
              <dd className="font-medium text-[#061322]">{quote ? formatINR(quote.taxPaise) : "—"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-[#b98b43]/25 pt-3">
              <dt className="font-semibold text-[#061322]">Total</dt>
              <dd className="font-display text-2xl font-semibold text-[#061322]">{formatINR(total)}</dd>
            </div>
          </dl>

          <button type="submit" disabled={disabled || isSubmitting || paying} className="btn-gold mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting || paying ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} />}
            {isSubmitting || paying ? "Starting secure payment…" : "Pay Securely"}
          </button>

          {pendingOrder && (
            <Link
              href={`/orders/${pendingOrder.number}?token=${encodeURIComponent(pendingOrder.token)}`}
              className="btn-outline-dark mt-2 w-full"
            >
              View saved order
            </Link>
          )}

          <div className="mt-4 space-y-2 text-[0.68rem] leading-4 text-[#766b59]">
            <p className="flex items-start gap-2">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
              Payment is processed by Razorpay. Vasudhaiva never stores card or UPI credentials.
            </p>
            <p className="flex items-start gap-2">
              <CreditCard size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
              The server verifies the payment signature and captured amount before confirming the order.
            </p>
            <p className="flex items-start gap-2">
              <Check size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
              Stock is reserved while you pay, then released if payment is not completed in time.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label">
        {label}
      </label>
      {children}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

function Notice({ tone, children }: { tone: "warning" | "error"; children: React.ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`mt-5 flex items-start gap-2.5 rounded-lg border p-4 text-sm leading-6 ${
        tone === "error"
          ? "border-[#a33a32]/25 bg-[#a33a32]/7 text-[#8f322b]"
          : "border-[#b98b43]/35 bg-[#f7ecd5] text-[#6b5f4c]"
      }`}
    >
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      {children}
    </div>
  );
}
