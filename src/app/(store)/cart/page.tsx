import { CartView } from "@/components/cart/cart-view";

export const metadata = {
  title: "Shopping Cart",
  description: "Review the fragrances in your Vasudhaiva shopping cart before checkout.",
  alternates: { canonical: "/cart" },
  robots: { index: false, follow: true },
};

export default function CartPage() {
  return (
    <section className="bg-theme-page">
      <CartView />
    </section>
  );
}
