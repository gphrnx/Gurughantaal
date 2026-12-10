import { CheckoutForm, type SavedCheckoutAddress } from "@/components/checkout/checkout-form";
import { razorpayConfigured, supabaseConfigured } from "@/lib/env";
import { createAuthClient } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Secure Checkout",
  description: "Complete your Vasudhaiva order with secure server-verified payment.",
  robots: { index: false, follow: false },
};

export default async function CheckoutPage() {
  let initialCustomer: { name: string; email: string; phone: string } | null = null;
  let savedAddresses: SavedCheckoutAddress[] = [];

  if (supabaseConfigured) {
    const supabase = await createAuthClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        const [{ data: profile }, { data: addresses }] = await Promise.all([
          supabase
            .from("profiles")
            .select("full_name, email, phone")
            .eq("id", user.id)
            .maybeSingle(),
          supabase
            .from("addresses")
            .select("id, label, recipient_name, phone, line1, line2, landmark, city, state, postal_code, is_default")
            .eq("user_id", user.id)
            .order("is_default", { ascending: false })
            .order("created_at", { ascending: false })
            .limit(10),
        ]);

        initialCustomer = {
          name: profile?.full_name || "",
          email: profile?.email || user.email || "",
          phone: profile?.phone || "",
        };
        savedAddresses = (addresses ?? []) as SavedCheckoutAddress[];
      }
    }
  }

  return (
    <section className="bg-[#f9f0dd]">
      <CheckoutForm
        paymentsEnabled={razorpayConfigured}
        storeReady={supabaseConfigured}
        initialCustomer={initialCustomer}
        savedAddresses={savedAddresses}
      />
    </section>
  );
}
