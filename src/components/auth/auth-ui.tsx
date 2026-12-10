import Link from "next/link";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { OrnamentDivider } from "@/components/brand/ornaments";

export function AuthCard({
  eyebrow,
  title,
  description,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#c99a42]/40 bg-[#fff9ec] p-5 shadow-[0_20px_55px_rgba(3,14,27,0.1)] sm:p-7">
      <p className="eyebrow text-[#8b631f]">{eyebrow}</p>
      <h1 className="mt-1.5 font-display text-[2.5rem] leading-none text-[#061322]">{title}</h1>
      <OrnamentDivider tone="dark" className="mt-3 max-w-[180px]" />
      <p className="mt-3 text-[0.82rem] leading-6 text-[#5c5548]">{description}</p>
      <div className="mt-5">{children}</div>
      {footer && <div className="mt-5 border-t border-[#b98b43]/25 pt-4 text-center text-[0.78rem] text-[#6b5f4c]">{footer}</div>}
      <p className="mt-4 flex items-start gap-2 text-[0.65rem] leading-4 text-[#857b6a]">
        <ShieldCheck size={13} className="mt-0.5 shrink-0 text-[#8b631f]" />
        We never ask for OTPs, UPI PINs or card details over email, phone or messaging.
      </p>
    </div>
  );
}

export function AuthConfigNotice() {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-[#b98b43]/35 bg-[#f7ecd5] p-3.5 text-[0.72rem] leading-5 text-[#6b5f4c]">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
      <span>
        Accounts are not configured in this environment. Set the Supabase environment variables
        to enable sign-in.{" "}
        <Link href="/contact" className="link-gold">
          Contact us
        </Link>{" "}
        if you need help with an existing order.
      </span>
    </div>
  );
}

export function AuthError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-[0.74rem] leading-5 text-[#8f322b]">
      {children}
    </p>
  );
}

export function AuthSuccess({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-[0.74rem] leading-5 text-[#285b43]">
      {children}
    </p>
  );
}
