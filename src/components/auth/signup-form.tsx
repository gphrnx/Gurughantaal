"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Eye, EyeOff, Loader2, UserPlus } from "lucide-react";
import { AuthCard, AuthConfigNotice, AuthError, AuthSuccess } from "@/components/auth/auth-ui";
import { browserAuthConfigured, createBrowserSupabaseClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/utils";

export function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = safeRedirectPath(searchParams.get("next"), "/account");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [consent, setConsent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (fullName.trim().length < 2) return setError("Please enter your full name.");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("The passwords do not match.");
    if (!consent) return setError("Please agree to the terms and privacy policy.");

    const supabase = createBrowserSupabaseClient();
    if (!supabase) return setError("Authentication is not configured in this environment.");

    setLoading(true);
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: { full_name: fullName.trim(), phone: phone.trim() },
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        },
      });
      if (signUpError) {
        setError(signUpError.message);
        return;
      }
      if (data.session) {
        router.replace(next);
        router.refresh();
        return;
      }
      setSuccess(
        "Your account has been created. Please check your email for a confirmation link before signing in.",
      );
    } catch {
      setError("We could not create your account. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      eyebrow="Join the family"
      title="Create Account"
      description="Save your details, follow orders and keep a wishlist of favourite fragrances."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/login?next=${encodeURIComponent(next)}`} className="link-gold font-semibold">
            Sign in
          </Link>
        </>
      }
    >
      {!browserAuthConfigured && <AuthConfigNotice />}
      <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3.5">
        {error && <AuthError>{error}</AuthError>}
        {success && <AuthSuccess>{success}</AuthSuccess>}
        <div>
          <label htmlFor="signup-name" className="field-label">Full name</label>
          <input id="signup-name" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} className="field" required disabled={!browserAuthConfigured} />
        </div>
        <div>
          <label htmlFor="signup-email" className="field-label">Email address</label>
          <input id="signup-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="field" required disabled={!browserAuthConfigured} />
        </div>
        <div>
          <label htmlFor="signup-phone" className="field-label">Mobile number (optional)</label>
          <input id="signup-phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} className="field" disabled={!browserAuthConfigured} />
        </div>
        <div>
          <label htmlFor="signup-password" className="field-label">Password</label>
          <div className="relative">
            <input
              id="signup-password"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="field pr-11"
              required
              disabled={!browserAuthConfigured}
            />
            <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-1 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-[#756b5b]" aria-label={showPassword ? "Hide password" : "Show password"}>
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>
          <p className="mt-1 text-[0.65rem] text-[#857b6a]">At least 8 characters.</p>
        </div>
        <div>
          <label htmlFor="signup-confirm" className="field-label">Confirm password</label>
          <input id="signup-confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className="field" required disabled={!browserAuthConfigured} />
        </div>
        <label className="flex cursor-pointer items-start gap-2.5 text-[0.7rem] leading-5 text-[#5c5548]">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[#8b631f]" />
          <span>
            I agree to the{" "}
            <Link href="/policies/terms" target="_blank" className="link-gold">terms</Link> and{" "}
            <Link href="/policies/privacy" target="_blank" className="link-gold">privacy policy</Link>.
          </span>
        </label>
        <button type="submit" disabled={loading || !browserAuthConfigured} className="btn-gold w-full">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
          {loading ? "Creating account…" : "Create Account"}
        </button>
      </form>
    </AuthCard>
  );
}
