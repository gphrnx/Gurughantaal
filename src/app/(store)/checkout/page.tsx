import { CheckoutForm } from "@/components/checkout/checkout-form";
import { razorpayConfigured, supabaseConfigured } from "@/lib/env";

export const metadata = {
  title: "Secure Checkout",
  description: "Complete your Vasudhaiva order with secure server-verified payment.",
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <section className="bg-[#f9f0dd]">
      <CheckoutForm
        paymentsEnabled={razorpayConfigured}
        storeReady={supabaseConfigured}
      />
    </section>
  );
}
