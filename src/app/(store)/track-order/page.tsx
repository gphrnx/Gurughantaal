import Link from "next/link";
import { ArrowRight, LifeBuoy } from "lucide-react";
import { CornerOrnaments, OrnamentDivider } from "@/components/brand/ornaments";
import { TrackOrderForm } from "@/components/orders/track-order-form";

export const metadata = {
  title: "Track My Order",
  description: "Track the status of your Vasudhaiva order using your order number and email address.",
  alternates: { canonical: "/track-order" },
};

export default function TrackOrderPage() {
  return (
    <>
      <section className="cosmic frame-border relative overflow-hidden border-b border-[#c99a42]/35">
        <CornerOrnaments />
        <div className="container-page relative py-10 text-center lg:py-12">
          <p className="eyebrow text-[#d8b56b]">Order support</p>
          <h1 className="heading-hero mt-3 !text-[clamp(3rem,6vw,5.2rem)] text-[#f7dfa4]">Track My Order</h1>
          <OrnamentDivider className="mx-auto mt-4 max-w-[280px]" />
          <p className="body-copy mx-auto mt-4 max-w-lg text-[0.9rem]">
            Follow your order from confirmation to delivery. Have your order number and the
            email address used at checkout ready.
          </p>
        </div>
      </section>

      <section className="bg-[#f9f0dd] py-10 sm:py-14">
        <div className="container-page">
          <TrackOrderForm />
        </div>
      </section>

      <section className="bg-[#071728] py-10 text-center">
        <div className="container-narrow px-4">
          <LifeBuoy size={26} className="mx-auto text-[#d4a653]" />
          <h2 className="mt-3 font-display text-3xl text-[#f7dfa4]">Still need help?</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#f5e5c8]/65">
            Our team can help with payment, delivery or product questions. Please include your
            order number if you have one.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/contact" className="btn-gold">
              Contact Us <ArrowRight size={15} />
            </Link>
            <Link href="/fragrances" className="btn-outline">
              Browse Fragrances
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
