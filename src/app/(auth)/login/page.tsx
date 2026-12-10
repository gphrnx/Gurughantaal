import { Suspense } from "react";
import { LoginForm } from "@/components/auth/login-form";

export const metadata = {
  title: "Sign In",
  description: "Sign in to your Vasudhaiva account to view orders, addresses and your wishlist.",
  robots: { index: false, follow: true },
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl bg-[#f3e4c7]" />}>
      <LoginForm />
    </Suspense>
  );
}
