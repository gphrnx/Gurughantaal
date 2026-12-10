"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BadgePercent,
  Boxes,
  FileText,
  LayoutDashboard,
  Mail,
  Package,
  Settings,
  ShoppingBag,
  Tag,
  Truck,
  Users,
} from "lucide-react";

const links = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/products", label: "Products", icon: ShoppingBag },
  { href: "/admin/categories", label: "Categories", icon: Tag },
  { href: "/admin/orders", label: "Orders", icon: Package },
  { href: "/admin/inventory", label: "Inventory", icon: Boxes },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/coupons", label: "Coupons", icon: BadgePercent, adminOnly: true },
  { href: "/admin/shipping", label: "Shipping", icon: Truck, adminOnly: true },
  { href: "/admin/enquiries", label: "Enquiries", icon: Mail },
  { href: "/admin/content", label: "Content", icon: FileText },
  { href: "/admin/settings", label: "Settings", icon: Settings },
] as const;

export function AdminNav({ isSuperAdmin = false }: { isSuperAdmin?: boolean }) {
  const pathname = usePathname();
  const visible = links.filter((link) => !("adminOnly" in link) || !link.adminOnly || isSuperAdmin);
  return (
    <nav aria-label="Admin" className="mt-3">
      <ul className="space-y-1">
        {visible.map((link) => {
          const active =
            link.href === "/admin" ? pathname === "/admin" : pathname.startsWith(link.href);
          const Icon = link.icon;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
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
  );
}
