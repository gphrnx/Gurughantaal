"use client";

import Link from "next/link";
import { useState } from "react";
import { Loader2, Mail } from "lucide-react";
import { AuthCard, AuthConfigNotice, AuthError, AuthSuccess } from "@/components/auth/auth-ui";
import { browserAuthConfigured, createBrowserSupabaseClient } from "@/lib/supabase/client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return setError("Authentication is not configured in this environment.");
    setLoading(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/reset-password")}`,
      });
      if (resetError) {
        setError(resetError.message);
        return;
      }
      setSuccess(
        "If an account exists for that email, a password reset link has been sent. Please check your inbox and spam folder.",
      );
    } catch {
      setError("We could not send the reset email. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      eyebrow="Password recovery"
      title="Forgot Password"
      description="Enter the email address linked to your account and we will send a secure reset link."
      footer={
        <Link href="/login" className="link-gold font-semibold">
          Back to sign in
        </Link>
      }
    >
      {!browserAuthConfigured && <AuthConfigNotice />}
      <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3.5">
        {error && <AuthError>{error}</AuthError>}
        {success && <AuthSuccess>{success}</AuthSuccess>}
        <div>
          <label htmlFor="forgot-email" className="field-label">Email address</label>
          <input
            id="forgot-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="field"
            required
            disabled={!browserAuthConfigured}
          />
        </div>
        <button type="submit" disabled={loading || !browserAuthConfigured} className="btn-gold w-full">
          {loading ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
          {loading ? "Sending…" : "Send Reset Link"}
        </button>
      </form>
    </AuthCard>
  );
}
