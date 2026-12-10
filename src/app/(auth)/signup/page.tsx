import { Suspense } from "react";
import { SignupForm } from "@/components/auth/signup-form";

export const metadata = {
  title: "Create Account",
  description: "Create a Vasudhaiva account to save addresses, follow orders and keep a wishlist.",
  robots: { index: false, follow: true },
};

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl bg-[#f3e4c7]" />}>
      <SignupForm />
    </Suspense>
  );
}
