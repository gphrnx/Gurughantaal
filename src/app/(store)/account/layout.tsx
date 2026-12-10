import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut, MapPin, Package, UserRound, Heart, LayoutDashboard } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/auth";
import { accountLinks } from "@/lib/site";

const icons = {
  "/account": LayoutDashboard,
  "/account/orders": Package,
  "/account/addresses": MapPin,
  "/account/wishlist": Heart,
  "/account/profile": UserRound,
} as const;

export default async function AccountLayout({ children }: { children: ReactNode }) {
  const context = await getCurrentProfile();
  if (!context) {
    redirect("/login?next=/account");
  }

  const name = context.profile?.full_name || context.user.email || "Vasudhaiva customer";

  return (
    <div className="bg-[#f9f0dd]">
      <div className="container-page py-8 sm:py-12">
        <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
          <aside className="h-fit rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4 lg:sticky lg:top-[120px]">
            <div className="border-b border-[#b98b43]/25 pb-3">
              <p className="eyebrow text-[#8b631f]">My account</p>
              <p className="mt-1 truncate font-display text-xl text-[#061322]">{name}</p>
              <p className="truncate text-[0.68rem] text-[#7b745f]">{context.user.email}</p>
            </div>
            <nav aria-label="Account" className="mt-3">
              <ul className="space-y-1">
                {accountLinks.map((link) => {
                  const Icon = icons[link.href as keyof typeof icons] || LayoutDashboard;
                  return (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[0.8rem] text-[#5c5548] transition hover:bg-[#c99a42]/10 hover:text-[#061322]"
                      >
                        <Icon size={16} className="text-[#8b631f]" />
                        {link.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <form action="/auth/signout" method="post" className="mt-3 border-t border-[#b98b43]/25 pt-3">
              <button type="submit" className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-[0.8rem] text-[#8b322b] transition hover:bg-[#a33a32]/8">
                <LogOut size={16} />
                Sign out
              </button>
            </form>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    </div>
  );
}
