import Link from "next/link";
import { Compass, Home } from "lucide-react";
import { LotusMark } from "@/components/brand/ornaments";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { StoreFooter } from "@/components/layout/footer";
import { StoreHeader } from "@/components/layout/store-header";
import { ToastRegion } from "@/components/ui/toast-region";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col">
      <StoreHeader />
      <main className="cosmic relative flex flex-1 items-center justify-center overflow-hidden px-4 py-16 text-center">
      <div className="relative z-10 max-w-lg">
        <LotusMark className="mx-auto h-12 w-20 text-theme-border" />
        <p className="mt-5 font-display text-[7rem] leading-none text-theme-heading">404</p>
        <h1 className="mt-2 font-display text-3xl text-theme-heading">This path has faded into the incense smoke.</h1>
        <p className="mt-3 text-sm leading-6 text-theme-body">
          The page you are looking for may have moved or no longer exists. Continue exploring the
          Vasudhaiva collection.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Link href="/" className="btn-gold">
            <Home size={15} /> Return Home
          </Link>
          <Link href="/fragrances" className="btn-outline">
            <Compass size={15} /> Browse Fragrances
          </Link>
        </div>
      </div>
      </main>
      <StoreFooter />
      <CartDrawer />
      <ToastRegion />
    </div>
  );
}
