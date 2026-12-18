"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BadgePercent,
  Boxes,
  CreditCard,
  FileText,
  LayoutDashboard,
  Mail,
  Menu,
  Package,
  Settings,
  ShoppingBag,
  Tag,
  Truck,
  Users,
  X,
} from "lucide-react";

const links = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/products", label: "Products", icon: ShoppingBag },
  { href: "/admin/categories", label: "Categories", icon: Tag },
  { href: "/admin/orders", label: "Orders", icon: Package },
  { href: "/admin/payments", label: "Payments", icon: CreditCard },
  { href: "/admin/inventory", label: "Inventory", icon: Boxes },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/coupons", label: "Coupons", icon: BadgePercent, adminOnly: true },
  { href: "/admin/shipping", label: "Shipping", icon: Truck, adminOnly: true },
  { href: "/admin/enquiries", label: "Enquiries", icon: Mail },
  { href: "/admin/content", label: "Content", icon: FileText },
  { href: "/admin/settings", label: "Settings", icon: Settings },
] as const;

export function AdminNav({
  isSuperAdmin = false,
  userName,
  userRole,
  footer,
}: {
  isSuperAdmin?: boolean;
  userName?: string;
  userRole?: string;
  footer?: ReactNode;
}) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const visible = links.filter((link) => !("adminOnly" in link) || !link.adminOnly || isSuperAdmin);
  const currentLink = visible.find((link) =>
    link.href === "/admin" ? pathname === "/admin" : pathname.startsWith(link.href),
  );

  return (
    <div className="mt-3 flex flex-col lg:mt-4 lg:flex-1">
      <div className="flex items-center justify-between gap-2 lg:hidden">
        <span className="truncate text-xs font-semibold text-[#5c5548]">
          {currentLink ? currentLink.label : "Admin Menu"}
        </span>
        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-expanded={mobileOpen}
          aria-controls="admin-nav-drawer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#c99a42]/40 bg-[#f7ecd5] px-3 text-xs font-semibold text-[#061322]"
        >
          {mobileOpen ? <X size={15} /> : <Menu size={15} />}
          {mobileOpen ? "Close" : "Menu"}
        </button>
      </div>

      <div
        id="admin-nav-drawer"
        className={`${mobileOpen ? "mt-3 flex flex-col" : "hidden"} lg:mt-0 lg:flex lg:flex-1 lg:flex-col`}
      >
        {userName && (
          <div className="mb-3 rounded-lg border border-[#c99a42]/25 bg-[#f7ecd5] p-3">
            <p className="truncate text-[0.78rem] font-semibold text-[#061322]">{userName}</p>
            {userRole && <p className="truncate text-[0.65rem] text-[#7b745f]">{userRole}</p>}
          </div>
        )}

        <nav aria-label="Admin">
          <ul className="space-y-1">
            {visible.map((link) => {
              const active =
                link.href === "/admin" ? pathname === "/admin" : pathname.startsWith(link.href);
              const Icon = link.icon;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={() => setMobileOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[0.8rem] transition ${
                      active
                        ? "bg-[#0b2038] font-semibold text-[#f7dfa4]"
                        : "text-[#5c5548] hover:bg-[#c99a42]/10 hover:text-[#061322]"
                    }`}
                  >
                    <Icon size={16} className={active ? "text-[#d4a653]" : "text-[#8b631f]"} />
                    <span className={active ? "text-[#f7dfa4]" : ""}>{link.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {footer && (
          <div className="mt-4 space-y-1 border-t border-[#b98b43]/25 pt-3 lg:mt-auto">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
