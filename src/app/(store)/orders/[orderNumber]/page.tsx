import { Suspense } from "react";
import type { Metadata } from "next";
import { OrderView } from "@/components/orders/order-view";
import { razorpayConfigured } from "@/lib/env";
import { getCurrentProfile } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ orderNumber: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { orderNumber } = await params;
  return {
    title: `Order ${orderNumber}`,
    description: "View your Vasudhaiva order status and details.",
    robots: { index: false, follow: false },
  };
}

export default async function OrderPage({ params }: PageProps) {
  const [{ orderNumber }, profileContext] = await Promise.all([params, getCurrentProfile()]);
  return (
    <section className="bg-[#f9f0dd]">
      <Suspense
        fallback={
          <div className="container-page py-16">
            <div className="mx-auto h-72 max-w-3xl animate-pulse rounded-2xl border border-[#c99a42]/25 bg-[#f3e4c7]" />
          </div>
        }
      >
        <OrderView
          orderNumber={orderNumber}
          paymentsEnabled={razorpayConfigured}
          authenticated={Boolean(profileContext?.user)}
        />
      </Suspense>
    </section>
  );
}
