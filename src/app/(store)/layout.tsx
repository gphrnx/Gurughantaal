import type { ReactNode } from "react";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { StoreFooter } from "@/components/layout/footer";
import { StoreHeader } from "@/components/layout/store-header";
import { ToastRegion } from "@/components/ui/toast-region";

export default function StoreLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <StoreHeader />
      <main id="main-content" className="flex-1">
        {children}
      </main>
      <StoreFooter />
      <CartDrawer />
      <ToastRegion />
    </div>
  );
}
