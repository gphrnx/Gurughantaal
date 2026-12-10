import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, LogOut, ShieldAlert, Store } from "lucide-react";
import { AdminNav } from "@/components/admin/admin-nav";
import { BrandLogo } from "@/components/brand/logo";
import { LotusMark } from "@/components/brand/ornaments";
import { supabaseConfigured } from "@/lib/env";
import { getCurrentProfile } from "@/lib/supabase/auth";

export const metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const context = await getCurrentProfile();

  if (!supabaseConfigured || !context) {
    return (
      <AdminGate
        configured={supabaseConfigured}
        signedIn={Boolean(context)}
      />
    );
  }

  if (!context.isAdmin) {
    return <AdminGate configured signedIn denied />;
  }

  const name = context.profile?.full_name || context.user.email || "Team member";
  const role = context.isSuperAdmin ? "Administrator" : "Staff";

  return (
    <div className="min-h-screen bg-[#f6ecd8]">
      <div className="mx-auto grid min-h-screen max-w-[1600px] lg:grid-cols-[250px_1fr]">
        <aside className="border-b border-[#c99a42]/25 bg-[#fff9ec] px-4 py-4 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-2">
            <BrandLogo variant="mark" />
            <span className="rounded-full border border-[#c99a42]/40 px-2 py-0.5 text-[0.6rem] font-semibold uppercase tracking-[0.12em] text-[#7a561d]">
              Admin
            </span>
          </div>
          <div className="mt-4 rounded-lg border border-[#c99a42]/25 bg-[#f7ecd5] p-3">
            <p className="truncate text-[0.78rem] font-semibold text-[#061322]">{name}</p>
            <p className="truncate text-[0.65rem] text-[#7b745f]">{role}</p>
          </div>
          <AdminNav isSuperAdmin={context.isSuperAdmin} />
          <div className="mt-4 space-y-1 border-t border-[#b98b43]/25 pt-3">
            <Link
              href="/"
              className="flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-[0.78rem] text-[#5c5548] hover:bg-[#c99a42]/10 hover:text-[#061322]"
            >
              <Store size={15} className="text-[#8b631f]" /> View storefront
            </Link>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="flex min-h-10 w-full items-center gap-2.5 rounded-lg px-3 text-[0.78rem] text-[#8b322b] hover:bg-[#a33a32]/8"
              >
                <LogOut size={15} /> Sign out
              </button>
            </form>
          </div>
        </aside>

        <main className="min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
          <div className="mb-4 flex items-center justify-between gap-3 lg:hidden">
            <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6f5a36]">
              <ArrowLeft size={14} /> Storefront
            </Link>
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

function AdminGate({
  configured,
  signedIn,
  denied = false,
}: {
  configured: boolean;
  signedIn: boolean;
  denied?: boolean;
}) {
  return (
    <div className="cosmic flex min-h-screen items-center justify-center px-4 py-16">
      <div className="w-full max-w-lg rounded-2xl border border-[#c99a42]/35 bg-[#071728] p-8 text-center shadow-[0_30px_80px_rgba(0,0,0,0.35)]">
        <LotusMark className="mx-auto h-12 w-20 text-[#d4a653]" />
        <h1 className="mt-5 font-display text-4xl text-[#f7dfa4]">Admin access</h1>
        <p className="mt-3 text-sm leading-6 text-[#f5e5c8]/65">
          {!configured
            ? "The store database is not configured in this environment. Admin tools require Supabase credentials and an assigned admin role."
            : denied
              ? "Your account is signed in but does not have an admin or staff role. Ask an administrator to assign a role before using these tools."
              : "Sign in with an account that has an admin or staff role to manage the store."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {configured && !signedIn && (
            <Link href="/login?next=/admin" className="btn-gold">
              Sign in
            </Link>
          )}
          <Link href="/" className="btn-outline">
            Return to store
          </Link>
        </div>
        {denied && (
          <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#a33a32]/30 bg-[#a33a32]/10 p-3 text-left text-[0.7rem] leading-5 text-[#f5c7c2]">
            <ShieldAlert size={15} className="mt-0.5 shrink-0" />
            Roles are stored in the <code>user_roles</code> table and enforced by database
            row-level security.
          </p>
        )}
      </div>
    </div>
  );
}
