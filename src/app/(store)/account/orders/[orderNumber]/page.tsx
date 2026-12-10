import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OrderView } from "@/components/orders/order-view";
import { getOrderForAccess } from "@/lib/commerce/orders";
import { razorpayConfigured } from "@/lib/env";
import { getCurrentProfile } from "@/lib/supabase/auth";

type PageProps = { params: Promise<{ orderNumber: string }> };

export const metadata: Metadata = {
  title: "Order details",
  robots: { index: false, follow: false },
};

export default async function AccountOrderPage({ params }: PageProps) {
  const { orderNumber } = await params;
  const context = await getCurrentProfile();
  if (!context) return null;

  const access = await getOrderForAccess({
    orderNumber,
    userId: context.user.id,
  });
  if (!access.order) notFound();

  return (
    <Suspense
      fallback={
        <div className="h-72 animate-pulse rounded-2xl border border-[#c99a42]/25 bg-[#f3e4c7]" />
      }
    >
      <OrderView
        orderNumber={orderNumber}
        paymentsEnabled={razorpayConfigured}
        authenticated
      />
    </Suspense>
  );
}
