import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { calculateTaxInclusive, formatINR } from "@/lib/utils";
import { couponDiscountValue } from "@/lib/admin/validation";
import { cartInputSchema } from "@/lib/validation/checkout";
import { useCartStore } from "@/store/cart-store";
import { CartView } from "@/components/cart/cart-view";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={String(props.src ?? "")} alt={String(props.alt ?? "")} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

describe("Phase F3 — Pricing, GST & Coupon Regression Suite", () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], couponCode: null, hasHydrated: true });
    vi.restoreAllMocks();
  });

  it("formats whole rupees cleanly and preserves fractional paise for discounts and GST", () => {
    expect(formatINR(14900)).toBe("₹149");
    expect(formatINR(19900)).toBe("₹199");
    expect(formatINR(1490)).toBe("₹14.90");
    expect(formatINR(1596)).toBe("₹15.96");
    expect(formatINR(13410)).toBe("₹134.10");
    expect(formatINR(1490, { showDecimals: false })).toBe("₹15");
  });

  it("extracts GST-inclusive tax accurately without double-charging", () => {
    // ₹149.00 at 12% GST => 14900 * 1200 / 11200 = 1596.428 -> 1596 paise (₹15.96)
    expect(calculateTaxInclusive(14900, 1200)).toBe(1596);
    // ₹134.10 (after 10% coupon) at 12% GST => 13410 * 1200 / 11200 = 1436.785 -> 1437 paise
    expect(calculateTaxInclusive(13410, 1200)).toBe(1437);
    // Zero-rated GST
    expect(calculateTaxInclusive(14900, 0)).toBe(0);
  });

  it("rejects client-supplied price manipulation in cartInputSchema", () => {
    const parsed = cartInputSchema.parse({
      items: [{ variantId: "491f04f0-16a3-4c6c-bef2-1438eb49dade", quantity: 2, unitPricePaise: 1 }],
      couponCode: "WELCOME10",
    });
    expect(parsed.items[0]).toEqual({
      variantId: "491f04f0-16a3-4c6c-bef2-1438eb49dade",
      quantity: 2,
    });
  });

  it("validates percentage and fixed coupon values for admin creation", () => {
    expect(couponDiscountValue({ type: "percentage", raw: "10" })).toBe(1000);
    expect(couponDiscountValue({ type: "percentage", raw: "100" })).toBe(10000);
    expect(couponDiscountValue({ type: "percentage", raw: "0" })).toBeNull();
    expect(couponDiscountValue({ type: "percentage", raw: "101" })).toBeNull();
    expect(couponDiscountValue({ type: "fixed", raw: "50" })).toBe(5000);
    expect(couponDiscountValue({ type: "fixed", raw: "0" })).toBeNull();
  });

  it("persists normalized coupon code in useCartStore and clears it on clearCoupon/clear", () => {
    useCartStore.getState().setCouponCode("  welcome 10 ");
    expect(useCartStore.getState().couponCode).toBe("WELCOME10");

    useCartStore.getState().clearCoupon();
    expect(useCartStore.getState().couponCode).toBeNull();

    useCartStore.getState().setCouponCode("SAVE50");
    useCartStore.getState().clear();
    expect(useCartStore.getState().couponCode).toBeNull();
  });

  it("applies valid coupon, recalculates on quantity change, handles invalid coupon, and removes coupon in CartView", async () => {
    const variantId = "491f04f0-16a3-4c6c-bef2-1438eb49dade";
    useCartStore.setState({
      hasHydrated: true,
      couponCode: null,
      items: [
        {
          variantId,
          productId: "prod-1",
          productSlug: "kasturi",
          productName: "Kasturi",
          hindiName: "कस्तूरी",
          variantLabel: "Sample 50g Pack",
          image: "/assets/products/kasturi.webp",
          unitPricePaise: 14900,
          mrpPaise: 19900,
          taxRateBps: 1200,
          maxQuantity: 10,
          quantity: 1,
          productType: "agarbatti",
        },
      ],
    });

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/cart/sync") {
        return new Response(JSON.stringify({ entries: [] }), { status: 200 });
      }
      if (url === "/api/cart/quote") {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          items: Array<{ variantId: string; quantity: number }>;
          couponCode?: string | null;
        };
        const qty = body.items[0]?.quantity ?? 1;
        const subtotal = 14900 * qty;
        if (body.couponCode === "EXPIRED") {
          return new Response(
            JSON.stringify({ ok: false, code: "COUPON_EXPIRED", message: "That coupon has expired." }),
            { status: 422 },
          );
        }
        const discount = body.couponCode === "SAVE10" ? Math.floor((subtotal * 1000) / 10000) : 0;
        const net = subtotal - discount;
        const tax = calculateTaxInclusive(net, 1200);
        return new Response(
          JSON.stringify({
            ok: true,
            quote: {
              lines: [],
              subtotalPaise: subtotal,
              discountPaise: discount,
              taxPaise: tax,
              shippingPaise: 0,
              totalPaise: net,
              couponCode: discount > 0 ? "SAVE10" : null,
              couponId: discount > 0 ? "c-1" : null,
              freeShippingThresholdPaise: 0,
              codAvailable: false,
              warnings: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<CartView />);

    // Initial un-discounted quote
    await waitFor(() => {
      expect(screen.getByText("₹15.96")).toBeInTheDocument();
    });

    // Try expired coupon -> shows error, keeps subtotal & GST intact
    const input = screen.getByLabelText(/coupon code/i);
    fireEvent.change(input, { target: { value: "EXPIRED" } });
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("That coupon has expired.");
    });
    expect(useCartStore.getState().couponCode).toBeNull();

    // Apply valid coupon SAVE10 (10% off ₹149 = ₹14.90, total ₹134.10, GST ₹14.37)
    fireEvent.change(input, { target: { value: "SAVE10" } });
    fireEvent.click(screen.getByRole("button", { name: /^apply$/i }));

    await waitFor(() => {
      expect(useCartStore.getState().couponCode).toBe("SAVE10");
      expect(screen.getByText("−₹14.90")).toBeInTheDocument();
      expect(screen.getByText("₹134.10")).toBeInTheDocument();
      expect(screen.getByText("₹14.37")).toBeInTheDocument();
    });

    // Increase quantity to 2 -> subtotal ₹298, discount ₹29.80, total ₹268.20
    fireEvent.click(screen.getByRole("button", { name: /increase quantity/i }));
    await waitFor(() => {
      expect(screen.getByText("−₹29.80")).toBeInTheDocument();
      expect(screen.getByText("₹268.20")).toBeInTheDocument();
    });

    // Remove coupon -> discount disappears, total returns to ₹298
    fireEvent.click(screen.getByRole("button", { name: /remove coupon SAVE10/i }));
    await waitFor(() => {
      expect(useCartStore.getState().couponCode).toBeNull();
      expect(screen.queryByText("−₹29.80")).not.toBeInTheDocument();
    });
  });
});
