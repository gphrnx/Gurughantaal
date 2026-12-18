"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Check,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";

export type SavedCheckoutAddress = {
  id: string;
  label: string | null;
  recipient_name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postal_code: string;
  is_default: boolean;
};
import { CouponPanel } from "@/components/cart/coupon-panel";
import { useHydrated } from "@/hooks/use-hydrated";
import { fetchServerCartQuote } from "@/lib/commerce/quote-client";
import { inferIndianStateFromPin, isValidIndianPin } from "@/lib/commerce/shipping";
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
  paymentMethod?: "razorpay" | "cod";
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
  initialCustomer = null,
  savedAddresses = [],
}: {
  paymentsEnabled: boolean;
  storeReady: boolean;
  initialCustomer?: { name: string; email: string; phone: string } | null;
  savedAddresses?: SavedCheckoutAddress[];
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const items = useCartStore((state) => state.items);
  const appliedCoupon = useCartStore((state) => state.couponCode);
  const shippingPinCode = useCartStore((state) => state.shippingPinCode);
  const setCouponCode = useCartStore((state) => state.setCouponCode);
  const clearCoupon = useCartStore((state) => state.clearCoupon);
  const setShippingLocation = useCartStore((state) => state.setShippingLocation);
  const clearCart = useCartStore((state) => state.clear);
  const defaultSaved = useMemo(
    () => savedAddresses.find((addr) => addr.is_default) ?? savedAddresses[0] ?? null,
    [savedAddresses],
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(defaultSaved?.id ?? null);
  const [billingSameAsShipping, setBillingSameAsShipping] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<"razorpay" | "cod">(
    paymentsEnabled ? "razorpay" : "cod",
  );
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [couponError, setCouponError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [quoteRefreshTick, setQuoteRefreshTick] = useState(0);
  const [customerEmailForQuote, setCustomerEmailForQuote] = useState<string | null>(
    initialCustomer?.email?.trim().toLowerCase() || null,
  );
  const [quotePin, setQuotePin] = useState<string | null>(defaultSaved?.postal_code ?? null);
  const [quoteState, setQuoteState] = useState<string | null>(defaultSaved?.state ?? null);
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
    setValue,
    getValues,
    unregister,
    formState: { errors, isSubmitting },
  } = useForm<CheckoutFormValues, unknown, CheckoutFormInput>({
    mode: "onTouched",
    resolver: zodResolver(checkoutFormSchema),
    defaultValues: {
      customerName: initialCustomer?.name || "",
      customerEmail: initialCustomer?.email || "",
      customerPhone: initialCustomer?.phone || "",
      note: "",
      address: {
        fullName: defaultSaved?.recipient_name || initialCustomer?.name || "",
        phone: defaultSaved?.phone || initialCustomer?.phone || "",
        email: initialCustomer?.email || "",
        line1: defaultSaved?.line1 || "",
        line2: defaultSaved?.line2 || "",
        landmark: defaultSaved?.landmark || "",
        city: defaultSaved?.city || "",
        state: defaultSaved?.state || "",
        postalCode: defaultSaved?.postal_code || "",
      },
      billingSameAsShipping: true,
      paymentMethod: paymentsEnabled ? "razorpay" : "cod",
      consent: false as true,
    },
  });

  const effectivePin = quotePin ?? shippingPinCode ?? "";
  const validPostalCode = isValidIndianPin(effectivePin) ? effectivePin.trim() : null;
  const effectiveState = quoteState ?? (validPostalCode ? inferIndianStateFromPin(validPostalCode) : null);

  useEffect(() => {
    if (!hydrated || !shippingPinCode) return;
    if (!getValues("address.postalCode")) {
      setValue("address.postalCode", shippingPinCode);
      const inferred = inferIndianStateFromPin(shippingPinCode);
      if (inferred && !getValues("address.state")) {
        setValue("address.state", inferred);
      }
    }
  }, [hydrated, shippingPinCode, getValues, setValue]);

  const validCustomerEmail = customerEmailForQuote;

  const signature = items.map((item) => `${item.variantId}:${item.quantity}`).join("|");

  useEffect(() => {
    if (!hydrated || items.length === 0 || !storeReady) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setQuoting(true);
      try {
        const result = await fetchServerCartQuote({
          items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
          couponCode: appliedCoupon,
          customerEmail: validCustomerEmail,
          postalCode: validPostalCode,
          state: effectiveState,
        });
        if (cancelled) return;
        setQuote(result.quote);
        setCouponError(result.couponError);
        setQuoteError(result.quoteError);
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
  }, [signature, hydrated, appliedCoupon, validCustomerEmail, validPostalCode, effectiveState, storeReady, quoteRefreshTick]);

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
        customerEmail: validCustomerEmail,
        postalCode: validPostalCode,
        state: effectiveState,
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

  function applySavedAddress(addr: SavedCheckoutAddress) {
    setSelectedAddressId(addr.id);
    setValue("address.fullName", addr.recipient_name, { shouldValidate: true });
    setValue("address.phone", addr.phone, { shouldValidate: true });
    if (!getValues("address.email") && getValues("customerEmail")) {
      setValue("address.email", getValues("customerEmail"), { shouldValidate: true });
    }
    setValue("address.line1", addr.line1, { shouldValidate: true });
    setValue("address.line2", addr.line2 || "");
    setValue("address.landmark", addr.landmark || "");
    setValue("address.city", addr.city, { shouldValidate: true });
    setValue("address.state", addr.state, { shouldValidate: true });
    setValue("address.postalCode", addr.postal_code, { shouldValidate: true });
    setQuotePin(addr.postal_code);
    setQuoteState(addr.state);
    setShippingLocation(addr.postal_code, addr.state);
    setCheckoutOpKey(`co_${crypto.randomUUID()}`);
  }

  function clearSelectedAddressForCustom() {
    setSelectedAddressId(null);
    setValue("address.line1", "");
    setValue("address.line2", "");
    setValue("address.landmark", "");
    setValue("address.city", "");
    setValue("address.state", "");
    setValue("address.postalCode", "");
    setQuotePin("");
    setQuoteState(null);
    setCheckoutOpKey(`co_${crypto.randomUUID()}`);
  }

  function copyContactToRecipient() {
    const name = getValues("customerName");
    const phone = getValues("customerPhone");
    const email = getValues("customerEmail");
    if (name) setValue("address.fullName", name, { shouldValidate: true });
    if (phone) setValue("address.phone", phone, { shouldValidate: true });
    if (email) setValue("address.email", email, { shouldValidate: true });
  }

  async function onSubmit(values: CheckoutFormInput) {
    setSubmitError("");
    if (!storeReady) return;
    if (items.length === 0) return;
    if (couponError) {
      setSubmitError("Please remove or fix the coupon code before completing your order.");
      return;
    }
    if (quote?.shippingServiceable === false) {
      setSubmitError(quote.shippingMessage || "Delivery is not available for the selected PIN code or state.");
      return;
    }
    if (quote?.shippingMinOrderMet === false) {
      setSubmitError(
        `Minimum order value for this delivery zone is ${formatINR(quote.shippingMinOrderPaise ?? 0)}.`,
      );
      return;
    }

    const idempotencyKey = checkoutOpKey;
    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...values,
          billingSameAsShipping,
          billingAddress: billingSameAsShipping ? null : values.billingAddress ?? null,
          items: items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
          couponCode: quote?.couponCode ?? (couponError ? null : appliedCoupon) ?? null,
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
      if (data.paymentMethod === "cod") {
        clearCart();
        clearCoupon();
        router.push(
          `/orders/${data.orderNumber}?token=${encodeURIComponent(data.accessToken || "")}&confirmed=1`,
        );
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
  const shippingBlocked =
    quote?.shippingServiceable === false || quote?.shippingMinOrderMet === false;
  const disabled = !storeReady || quoting || !quote || shippingBlocked;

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
          Online payments are currently unavailable. You can still place your order using Cash on Delivery.
        </Notice>
      )}
      {submitError && <Notice tone="error">{submitError}</Notice>}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="space-y-5">
          <fieldset className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <div>
              <legend className="font-display text-2xl text-[#061322]">Contact details</legend>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Full name" error={errors.customerName?.message} htmlFor="customerName">
                <input id="customerName" autoComplete="name" className="field" {...register("customerName")} />
              </Field>
              <Field label="Email" error={errors.customerEmail?.message} htmlFor="customerEmail">
                <input
                  id="customerEmail"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  className="field"
                  {...register("customerEmail", {
                    onBlur: (event) => {
                      const raw = String(event.target.value || "").trim().toLowerCase();
                      setCustomerEmailForQuote(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(raw) ? raw : null);
                    },
                  })}
                />
              </Field>
              <Field label="Mobile number" error={errors.customerPhone?.message} htmlFor="customerPhone">
                <input id="customerPhone" type="tel" inputMode="tel" autoComplete="tel" className="field" {...register("customerPhone")} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <legend className="font-display text-2xl text-[#061322]">Delivery address</legend>
              <button
                type="button"
                onClick={copyContactToRecipient}
                className="text-xs font-semibold text-[#8b631f] hover:underline"
              >
                Use contact details
              </button>
            </div>

            {savedAddresses.length > 0 && (
              <div className="mt-3 rounded-lg border border-[#c99a42]/25 bg-[#f7ecd5]/60 p-3">
                <p className="flex items-center gap-1.5 text-[0.72rem] font-semibold uppercase tracking-[0.08em] text-[#7a571e]">
                  <MapPin size={13} /> Saved addresses
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {savedAddresses.map((addr) => {
                    const active = selectedAddressId === addr.id;
                    return (
                      <button
                        key={addr.id}
                        type="button"
                        onClick={() => applySavedAddress(addr)}
                        aria-pressed={active}
                        className={`rounded-lg border p-2.5 text-left text-xs transition ${
                          active
                            ? "border-[#8b631f] bg-[#fff9ec] ring-1 ring-[#8b631f]"
                            : "border-[#c99a42]/30 bg-white/70 hover:border-[#8b631f]/60"
                        }`}
                      >
                        <p className="font-semibold text-[#061322]">
                          {addr.recipient_name}
                          {addr.label ? ` · ${addr.label}` : ""}
                          {addr.is_default ? " (Default)" : ""}
                        </p>
                        <p className="mt-0.5 truncate text-[#5c5548]">
                          {addr.line1}, {addr.city} {addr.postal_code}
                        </p>
                      </button>
                    );
                  })}
                </div>
                {selectedAddressId && (
                  <button
                    type="button"
                    onClick={clearSelectedAddressForCustom}
                    className="mt-2 text-[0.7rem] font-semibold text-[#6f4d1e] hover:underline"
                  >
                    + Enter a different address
                  </button>
                )}
              </div>
            )}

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
                  {...register("address.postalCode", {
                    onChange: (event) => {
                      const val = String(event.target.value || "").replace(/\D/g, "").slice(0, 6);
                      setQuotePin(val);
                      if (isValidIndianPin(val)) {
                        const inferred = inferIndianStateFromPin(val);
                        setShippingLocation(val, inferred || effectiveState || null);
                        if (inferred && !getValues("address.state")) {
                          setValue("address.state", inferred);
                          setQuoteState(inferred);
                        }
                      }
                    },
                  })}
                />
              </Field>
              <Field label="City" error={errors.address?.city?.message} htmlFor="city">
                <input id="city" autoComplete="shipping address-level2" className="field" {...register("address.city")} />
              </Field>
              <Field label="State" error={errors.address?.state?.message} htmlFor="state">
                <select
                  id="state"
                  autoComplete="shipping address-level1"
                  className="field"
                  {...register("address.state", {
                    onChange: (event) => {
                      const nextState = String(event.target.value || "").trim() || null;
                      setQuoteState(nextState);
                    },
                  })}
                >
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

          <fieldset className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
            <div>
              <legend className="font-display text-2xl text-[#061322]">Billing address</legend>
            </div>
            <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[#5c5548]">
              <input
                type="checkbox"
                checked={billingSameAsShipping}
                onChange={(event) => {
                  const next = event.target.checked;
                  setBillingSameAsShipping(next);
                  setValue("billingSameAsShipping", next);
                  if (next) {
                    unregister("billingAddress");
                  }
                }}
                className="h-4 w-4 accent-[#8b631f]"
              />
              Billing address same as delivery address
            </label>
            {!billingSameAsShipping && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Billing name" error={errors.billingAddress?.fullName?.message} htmlFor="billingFullName">
                  <input id="billingFullName" className="field" {...register("billingAddress.fullName")} />
                </Field>
                <Field label="Billing phone" error={errors.billingAddress?.phone?.message} htmlFor="billingPhone">
                  <input id="billingPhone" type="tel" inputMode="tel" className="field" {...register("billingAddress.phone")} />
                </Field>
                <Field label="Billing email" error={errors.billingAddress?.email?.message} htmlFor="billingEmail" className="sm:col-span-2">
                  <input id="billingEmail" type="email" inputMode="email" className="field" {...register("billingAddress.email")} />
                </Field>
                <Field label="Billing address line 1" error={errors.billingAddress?.line1?.message} htmlFor="billingLine1" className="sm:col-span-2">
                  <input id="billingLine1" className="field" {...register("billingAddress.line1")} />
                </Field>
                <Field label="Billing address line 2 (optional)" error={errors.billingAddress?.line2?.message} htmlFor="billingLine2" className="sm:col-span-2">
                  <input id="billingLine2" className="field" {...register("billingAddress.line2")} />
                </Field>
                <Field label="Billing PIN code" error={errors.billingAddress?.postalCode?.message} htmlFor="billingPostalCode">
                  <input id="billingPostalCode" inputMode="numeric" maxLength={6} className="field" {...register("billingAddress.postalCode")} />
                </Field>
                <Field label="Billing city" error={errors.billingAddress?.city?.message} htmlFor="billingCity">
                  <input id="billingCity" className="field" {...register("billingAddress.city")} />
                </Field>
                <Field label="Billing state" error={errors.billingAddress?.state?.message} htmlFor="billingState" className="sm:col-span-2">
                  <select id="billingState" className="field" {...register("billingAddress.state")}>
                    <option value="">Select state</option>
                    {indianStates.map((state) => (
                      <option key={state} value={state}>
                        {state}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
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
                </Link>
                ,{" "}
                <Link href="/policies/returns" target="_blank" className="link-gold">
                  return &amp; refund policy
                </Link>{" "}
                and{" "}
                <Link href="/policies/cancellation" target="_blank" className="link-gold">
                  cancellation policy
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
              <li key={item.variantId} className="flex items-center gap-3 py-2.5 text-[0.78rem]">
                <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded-md border border-[#c99a42]/30 bg-[#f1dfbd]">
                  <Image
                    src={item.image}
                    alt={item.productName}
                    fill
                    sizes="48px"
                    className="object-cover"
                  />
                </div>
                <span className="min-w-0 flex-1">
                  {item.hindiName && (
                    <span className="block font-hindi text-[0.7rem] text-[#7a571e]">
                      {item.hindiName}
                    </span>
                  )}
                  <span className="block truncate font-medium text-[#061322]">{item.productName}</span>
                  <span className="text-[#756b5b]">
                    {item.variantLabel} × {item.quantity}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  {item.mrpPaise > item.unitPricePaise && (
                    <span className="block text-[0.68rem] text-[#7d7260] line-through">
                      {formatINR(item.mrpPaise * item.quantity)}
                    </span>
                  )}
                  <span className="font-semibold text-[#061322]">
                    {formatINR(item.unitPricePaise * item.quantity)}
                  </span>
                </span>
              </li>
            ))}
          </ul>

          <CouponPanel
            key={appliedCoupon ?? "none"}
            inputId="checkout-coupon"
            appliedCoupon={appliedCoupon}
            discountPaise={quote?.discountPaise ?? 0}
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

          {quote?.shippingMessage && (
            <div
              className={`mt-3 rounded-lg px-3 py-2 text-[0.72rem] leading-5 ${
                quote.shippingServiceable === false
                  ? "bg-[#a33a32]/10 text-[#8f322b]"
                  : quote.shippingServiceable === true
                    ? "bg-[#2f6b4f]/10 text-[#285b43]"
                    : "bg-white/60 text-[#5c5548]"
              }`}
              role={quote.shippingServiceable === false ? "alert" : "status"}
            >
              {quote.shippingMessage}
            </div>
          )}

          {quote && quote.freeShippingThresholdPaise > 0 && quote.shippingServiceable !== false && (
            <div className="mt-2.5 rounded-lg border border-[#c99a42]/30 bg-white/60 px-3 py-2 text-[0.72rem]">
              {quote.shippingPaise === 0 ? (
                <p className="flex items-center gap-1.5 font-medium text-[#285b43]" role="status">
                  <Check size={13} /> You qualify for free shipping!
                </p>
              ) : (
                <p className="text-[#5c5548]" role="status">
                  Add <strong className="text-[#061322]">{formatINR(quote.freeShippingRemainingPaise ?? 0)}</strong> more for free shipping
                </p>
              )}
            </div>
          )}

          {quote && quote.shippingMinOrderMet === false && (
            <p className="mt-2.5 rounded-lg bg-[#a33a32]/10 px-3 py-2 text-[0.72rem] leading-5 text-[#8f322b]" role="alert">
              Minimum order value for this delivery zone is {formatINR(quote.shippingMinOrderPaise ?? 0)}.
            </p>
          )}

          <dl className="mt-4 space-y-2 border-t border-[#b98b43]/25 pt-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">Subtotal</dt>
              <dd className="font-medium text-[#061322]">{formatINR(quote?.subtotalPaise ?? localSubtotal)}</dd>
            </div>
            {quote && quote.discountPaise > 0 && (
              <div className="flex justify-between gap-3 text-[#2f6b4f]">
                <dt>Coupon discount{quote.couponCode ? ` (${quote.couponCode})` : ""}</dt>
                <dd className="font-medium">−{formatINR(quote.discountPaise)}</dd>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">
                Shipping{quote?.shippingZoneName ? ` (${quote.shippingZoneName})` : ""}
              </dt>
              <dd className="font-medium text-[#061322]">
                {quote
                  ? quote.shippingServiceable === false
                    ? "Unavailable"
                    : quote.shippingPaise === 0
                      ? "Free"
                      : formatINR(quote.shippingPaise)
                  : "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-[#5c5548]">GST (included)</dt>
              <dd className="font-medium text-[#061322]">{quote ? formatINR(quote.taxPaise) : "—"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-[#b98b43]/25 pt-3">
              <dt className="font-semibold text-[#061322]">Total</dt>
              <dd className="font-display text-2xl font-semibold text-[#061322]">{formatINR(total)}</dd>
            </div>
          </dl>

          <div className="mt-4 space-y-2 border-t border-[#b98b43]/25 pt-4">
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.14em] text-[#7a561d]">
              Payment method
            </p>
            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition ${
                !paymentsEnabled
                  ? "cursor-not-allowed border-[#c99a42]/20 bg-white/40 opacity-55"
                  : paymentMethod === "razorpay"
                    ? "border-[#8b631f] bg-[#fff9ec]"
                    : "border-[#c99a42]/30 bg-white/60 hover:border-[#c99a42]"
              }`}
            >
              <input
                type="radio"
                name="paymentMethodRadio"
                value="razorpay"
                disabled={!paymentsEnabled}
                checked={paymentMethod === "razorpay"}
                onChange={() => {
                  setPaymentMethod("razorpay");
                  setValue("paymentMethod", "razorpay");
                }}
                className="mt-0.5 h-3.5 w-3.5 accent-[#8b631f]"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold text-[#061322]">
                  <CreditCard size={13} className="text-[#8b631f]" /> Pay Online (Razorpay)
                </span>
                <span className="mt-0.5 block text-[0.68rem] text-[#6b5f4c]">
                  {paymentsEnabled
                    ? "UPI, Cards, Netbanking & Wallets"
                    : "Currently unavailable"}
                </span>
              </span>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition ${
                paymentMethod === "cod"
                  ? "border-[#8b631f] bg-[#fff9ec]"
                  : "border-[#c99a42]/30 bg-white/60 hover:border-[#c99a42]"
              }`}
            >
              <input
                type="radio"
                name="paymentMethodRadio"
                value="cod"
                checked={paymentMethod === "cod"}
                onChange={() => {
                  setPaymentMethod("cod");
                  setValue("paymentMethod", "cod");
                }}
                className="mt-0.5 h-3.5 w-3.5 accent-[#8b631f]"
              />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold text-[#061322]">
                  <Banknote size={13} className="text-[#8b631f]" /> Cash on Delivery (COD)
                </span>
                <span className="mt-0.5 block text-[0.68rem] text-[#6b5f4c]">
                  Pay in cash when your order arrives
                </span>
              </span>
            </label>
          </div>

          <button type="submit" disabled={disabled || isSubmitting || paying} className="btn-gold mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting || paying ? (
              <Loader2 size={16} className="animate-spin" />
            ) : paymentMethod === "cod" ? (
              <Banknote size={16} />
            ) : (
              <Lock size={16} />
            )}
            {isSubmitting || paying
              ? paymentMethod === "cod"
                ? "Placing order…"
                : "Starting secure payment…"
              : paymentMethod === "cod"
                ? "Place COD Order"
                : "Pay Securely"}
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
            {paymentMethod === "cod" ? (
              <>
                <p className="flex items-start gap-2">
                  <Banknote size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
                  Pay {formatINR(total)} in cash when your order is delivered to your address.
                </p>
                <p className="flex items-start gap-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-[#8b631f]" />
                  Your order is confirmed immediately and prepared for dispatch.
                </p>
              </>
            ) : (
              <>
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
              </>
            )}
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
