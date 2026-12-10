"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { AuthCard, AuthConfigNotice, AuthError } from "@/components/auth/auth-ui";
import { browserAuthConfigured, createBrowserSupabaseClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/utils";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeRedirectPath(searchParams.get("next"), "/account");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Authentication is not configured in this environment.");
      return;
    }
    setLoading(true);
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) {
        setError(
          signInError.message.toLowerCase().includes("invalid")
            ? "The email or password is incorrect."
            : signInError.message,
        );
        return;
      }
      router.replace(next);
      router.refresh();
    } catch {
      setError("We could not sign you in. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      eyebrow="Welcome back"
      title="Sign In"
      description="Access your orders, saved addresses and wishlist."
      footer={
        <>
          New to Vasudhaiva?{" "}
          <Link href={`/signup?next=${encodeURIComponent(next)}`} className="link-gold font-semibold">
            Create an account
          </Link>
        </>
      }
    >
      {!browserAuthConfigured && <AuthConfigNotice />}
      <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3.5">
        {error && <AuthError>{error}</AuthError>}
        <div>
          <label htmlFor="login-email" className="field-label">Email address</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="field"
            required
            disabled={!browserAuthConfigured}
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="field-label">Password</label>
            <Link href="/forgot-password" className="text-[0.7rem] font-semibold text-[#7a561d] hover:text-[#061322]">
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="field pr-11"
              required
              disabled={!browserAuthConfigured}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-[#756b5b] hover:text-[#061322]"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
        </div>
        <button type="submit" disabled={loading || !browserAuthConfigured} className="btn-gold w-full">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />}
          {loading ? "Signing in…" : "Sign In"}
        </button>
      </form>
    </AuthCard>
  );
}
