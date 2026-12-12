import { describe, expect, it, vi, beforeEach } from "vitest";
import { useCartStore } from "@/store/cart-store";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env", () => ({
  emailConfigured: false,
  env: {
    NEXT_PUBLIC_APP_URL: "http://localhost:3001",
    RESEND_API_KEY: "",
    EMAIL_FROM: "",
    EMAIL_REPLY_TO: "",
    BUSINESS_NOTIFICATION_EMAIL: "",
  },
  business: {
    name: "Vasudhaiva",
    legalName: "Gurughantaal",
    address: "New Delhi",
    supportEmail: "care@example.com",
    supportPhone: "+91 9999999999",
  },
}));

import { renderLowStockAlertEmailHtml } from "@/lib/notifications/email";

describe("Phase F8 — Inventory & Cart Stock Validation", () => {
  beforeEach(() => {
    useCartStore.getState().clear();
  });

  it("clamps cart additions to fresh incoming maxQuantity and rejects out-of-stock items", () => {
    const store = useCartStore.getState();

    const oos = store.addItem({
      variantId: "v-oos",
      productId: "p-1",
      productSlug: "chandan",
      productName: "Chandan",
      hindiName: "चंदन",
      variantLabel: "100g",
      image: "/assets/chandan.png",
      unitPricePaise: 25000,
      mrpPaise: 30000,
      taxRateBps: 1200,
      maxQuantity: 0,
      productType: "agarbatti",
    });
    expect(oos.ok).toBe(false);

    const first = store.addItem(
      {
        variantId: "v-1",
        productId: "p-1",
        productSlug: "chandan",
        productName: "Chandan",
        hindiName: "चंदन",
        variantLabel: "100g",
        image: "/assets/chandan.png",
        unitPricePaise: 25000,
        mrpPaise: 30000,
        taxRateBps: 1200,
        maxQuantity: 3,
        productType: "agarbatti",
      },
      2,
    );
    expect(first.ok).toBe(true);
    expect(useCartStore.getState().items[0]?.quantity).toBe(2);

    // Subsequent add with fresh maxQuantity=2 cannot exceed 2
    const clamped = useCartStore.getState().addItem(
      {
        variantId: "v-1",
        productId: "p-1",
        productSlug: "chandan",
        productName: "Chandan",
        hindiName: "चंदन",
        variantLabel: "100g",
        image: "/assets/chandan.png",
        unitPricePaise: 25000,
        mrpPaise: 30000,
        taxRateBps: 1200,
        maxQuantity: 2,
        productType: "agarbatti",
      },
      1,
    );
    expect(clamped.ok).toBe(false);
    expect(useCartStore.getState().items[0]?.quantity).toBe(2);

    // setQuantity also clamps to maxQuantity
    useCartStore.getState().setQuantity("v-1", 99);
    expect(useCartStore.getState().items[0]?.quantity).toBe(2);
  });

  it("renders HTML-escaped low-stock and out-of-stock alert emails", () => {
    const lowHtml = renderLowStockAlertEmailHtml({
      alertType: "low_stock",
      productName: "Oud <Royal>",
      sku: "OUD-100G",
      packLabel: "100g Pack",
      sellableStock: 3,
      threshold: 5,
    });
    expect(lowHtml).toContain("Low-stock alert");
    expect(lowHtml).toContain("Oud &lt;Royal&gt;");
    expect(lowHtml).toContain("OUD-100G");
    expect(lowHtml).toContain("/admin/inventory");

    const outHtml = renderLowStockAlertEmailHtml({
      alertType: "out_of_stock",
      productName: "Chandan",
      sku: "CHN-50G",
      packLabel: "50g Pack",
      sellableStock: 0,
      threshold: 5,
    });
    expect(outHtml).toContain("Out-of-stock alert");
    expect(outHtml).toContain("CHN-50G");
  });
});
