"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { AuthCard, AuthError, AuthSuccess } from "@/components/auth/auth-ui";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export function ResetPasswordForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [hasSession, setHasSession] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function checkSession() {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) {
        if (!cancelled) setChecking(false);
        return;
      }
      const { data } = await supabase.auth.getUser();
      if (cancelled) return;
      setHasSession(Boolean(data.user));
      setChecking(false);
    }
    void checkSession();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("The passwords do not match.");
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return setError("Authentication is not configured in this environment.");
    setLoading(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      setSuccess("Your password has been updated. Redirecting to your account…");
      window.setTimeout(() => {
        router.replace("/account");
        router.refresh();
      }, 1200);
    } catch {
      setError("We could not update your password. Please request a new reset link.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      eyebrow="Choose a new password"
      title="Reset Password"
      description="Set a new password for your Vasudhaiva account."
      footer={
        <Link href="/login" className="link-gold font-semibold">
          Back to sign in
        </Link>
      }
    >
      {checking ? (
        <p className="flex items-center gap-2 text-sm text-[#756b5b]">
          <Loader2 size={16} className="animate-spin" /> Checking your reset link…
        </p>
      ) : !hasSession ? (
        <AuthError>
          This reset link is missing or has expired. Please{" "}
          <Link href="/forgot-password" className="font-semibold underline">
            request a new one
          </Link>
          .
        </AuthError>
      ) : (
        <form onSubmit={onSubmit} noValidate className="mt-4 space-y-3.5">
          {error && <AuthError>{error}</AuthError>}
          {success && <AuthSuccess>{success}</AuthSuccess>}
          <div>
            <label htmlFor="reset-password" className="field-label">New password</label>
            <input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="field" required />
            <p className="mt-1 text-[0.65rem] text-[#857b6a]">At least 8 characters.</p>
          </div>
          <div>
            <label htmlFor="reset-confirm" className="field-label">Confirm new password</label>
            <input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} className="field" required />
          </div>
          <button type="submit" disabled={loading} className="btn-gold w-full">
            {loading ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />}
            {loading ? "Updating…" : "Update Password"}
          </button>
        </form>
      )}
    </AuthCard>
  );
}
