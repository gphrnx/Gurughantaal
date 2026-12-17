import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FragranceCard } from "@/components/catalogue/fragrance-card";
import { ProductGallery } from "@/components/catalogue/product-gallery";
import { ProductPurchasePanel } from "@/components/catalogue/product-purchase-panel";
import {
  getTestFixtureCatalogue,
  getTestFixtureProductBySlug,
  shouldUseTestFixtures,
} from "@/lib/catalogue-fixtures";
import { useCartStore } from "@/store/cart-store";
import { useUIStore } from "@/store/ui-store";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}));

describe("Phase F1 — Product Listing & Product Detail", () => {
  beforeEach(() => {
    pushMock.mockReset();
    useCartStore.setState({ items: [], hasHydrated: true });
    useUIStore.setState({ cartOpen: false });
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VASUDHAIVA_TEST_FIXTURES", "1");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://127.0.0.1:3105");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("VERCEL_ENV", "");
  });

  it("renders ProductGallery for preview-only products and falls back cleanly on broken images", () => {
    const ved = getTestFixtureProductBySlug("ved-masala")!;
    expect(ved.images.length).toBeGreaterThan(0);

    const { container } = render(
      <ProductGallery images={ved.images} productName={ved.englishName} isPreview={ved.isPreview} />,
    );
    const img = container.querySelector("img");
    expect(img).not.toBeNull();

    // Simulate broken image -> branded placeholder appears
    fireEvent.error(img!);
    expect(screen.getByRole("img", { name: ved.images[0].alt })).toBeInTheDocument();

    // Open and close native <dialog> lightbox
    fireEvent.click(screen.getByRole("button", { name: /zoom image of/i }));
    const dialog = container.querySelector("dialog");
    expect(dialog).not.toBeNull();
    expect(dialog).toHaveAttribute("open");
    fireEvent.click(screen.getByRole("button", { name: /close image viewer/i }));
    expect(container.querySelector("dialog")).toBeNull();
  });

  it("renders Quick Add to Cart for single-variant product and Select Options for multi-variant product", () => {
    const catalogue = getTestFixtureCatalogue();
    const kasturi = catalogue.find((f) => f.slug === "kasturi")!;
    const rudraksha = catalogue.find((f) => f.slug === "rudraksha-scented")!;
    const mallika = catalogue.find((f) => f.slug === "mallika-masala")!;
    const ved = catalogue.find((f) => f.slug === "ved-masala")!;

    // Single-format + single-variant fragrance card -> Quick Add to Cart
    const singleFormatKasturi = { ...kasturi, products: [kasturi.products[0]] };
    const { rerender } = render(<FragranceCard fragrance={singleFormatKasturi} />);
    expect(screen.getByText("Agarbatti")).toBeInTheDocument();
    expect(screen.getByText("In stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add to cart/i })).toBeEnabled();

    // Multi-variant fragrance card -> Select Options
    rerender(<FragranceCard fragrance={rudraksha} />);
    expect(screen.getByRole("link", { name: /select options/i })).toHaveAttribute(
      "href",
      "/products/rudraksha-scented",
    );

    // Out-of-stock single-variant fragrance card -> Out of stock + View Product
    rerender(<FragranceCard fragrance={mallika} />);
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view product/i })).toBeInTheDocument();

    // Preview-only fragrance card -> Collection preview (not "Format to be announced")
    rerender(<FragranceCard fragrance={ved} />);
    expect(screen.getByText("Collection preview")).toBeInTheDocument();
    expect(screen.queryByText(/format to be announced/i)).not.toBeInTheDocument();
  });

  it("supports variant selection, quantity controls, Add to Cart, and Buy Now on ProductPurchasePanel", () => {
    const rudraksha = getTestFixtureProductBySlug("rudraksha-scented")!;
    render(<ProductPurchasePanel product={rudraksha} />);

    // Defaults to first in-stock variant (50g Pack @ ₹149) rather than out-of-stock 250g Temple Pack
    expect(screen.getByText("₹149")).toBeInTheDocument();
    expect(screen.getByText(/in stock · 15 available/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /250g temple pack/i })).toBeDisabled();

    // Switch to 120g Jar (₹349, MRP ₹399, 13% off, stock 5)
    fireEvent.click(screen.getByRole("button", { name: /120g jar/i }));
    expect(screen.getByText("₹349")).toBeInTheDocument();
    expect(screen.getByText("MRP ₹399")).toBeInTheDocument();
    expect(screen.getByText(/in stock · 5 available/i)).toBeInTheDocument();

    // Increment quantity to 2 and Add to Cart
    fireEvent.click(screen.getByRole("button", { name: /increase quantity/i }));
    fireEvent.click(screen.getByRole("button", { name: /add to cart/i }));

    const cartItems = useCartStore.getState().items;
    expect(cartItems).toHaveLength(1);
    expect(cartItems[0]).toMatchObject({
      variantId: "fixture-var-rudraksha-120g",
      quantity: 2,
      unitPricePaise: 34900,
    });
    expect(useUIStore.getState().cartOpen).toBe(true);

    // Buy Now navigates to /checkout
    fireEvent.click(screen.getByRole("button", { name: /buy now/i }));
    expect(pushMock).toHaveBeenCalledWith("/checkout");
  });

  it("disables purchase actions when product is out of stock and preserves fragrance context for preview enquiry", () => {
    const mallika = getTestFixtureProductBySlug("mallika-masala")!;
    const { rerender } = render(<ProductPurchasePanel product={mallika} />);
    expect(screen.getByRole("button", { name: /add to cart/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /buy now/i })).toBeDisabled();
    expect(screen.getByText("Currently unavailable")).toBeInTheDocument();

    const ved = getTestFixtureProductBySlug("ved-masala")!;
    rerender(<ProductPurchasePanel product={ved} />);
    expect(screen.getByRole("link", { name: /enquire about this fragrance/i })).toHaveAttribute(
      "href",
      "/contact?type=product&fragrance=Ved%20Masala",
    );
  });

  it("blocks test fixtures in any production or deployed environment", () => {
    expect(
      shouldUseTestFixtures({
        NODE_ENV: "production",
        VASUDHAIVA_TEST_FIXTURES: "1",
        NEXT_PUBLIC_APP_URL: "http://localhost:3001",
      }),
    ).toBe(false);

    expect(
      shouldUseTestFixtures({
        NODE_ENV: "development",
        VASUDHAIVA_TEST_FIXTURES: "1",
        VERCEL: "1",
        NEXT_PUBLIC_APP_URL: "http://localhost:3001",
      }),
    ).toBe(false);

    expect(
      shouldUseTestFixtures({
        NODE_ENV: "development",
        VASUDHAIVA_TEST_FIXTURES: "1",
        SUPABASE_SERVICE_ROLE_KEY: "sb_secret_real",
        NEXT_PUBLIC_APP_URL: "http://localhost:3001",
      }),
    ).toBe(false);

    expect(
      shouldUseTestFixtures({
        NODE_ENV: "development",
        VASUDHAIVA_TEST_FIXTURES: "1",
        NEXT_PUBLIC_APP_URL: "https://vasudhaiva.example.com",
      }),
    ).toBe(false);

    expect(
      shouldUseTestFixtures({
        NODE_ENV: "test",
        VASUDHAIVA_TEST_FIXTURES: "1",
        NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3105",
      }),
    ).toBe(true);
  });
});
