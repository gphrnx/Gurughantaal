import Link from "next/link";
import { AlertTriangle, CheckCircle2, KeyRound, ShieldAlert, UserRound } from "lucide-react";
import { getCurrentProfile } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import { requestAccountDeletionAction, updateProfileAction } from "../actions";

export const metadata = {
  title: "Profile",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ saved?: string; error?: string; deletion?: string }>;

export default async function ProfilePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const context = await getCurrentProfile();
  if (!context) return null;

  const profile = context.profile;
  const deletionRequested = Boolean(profile?.deletion_requested_at);

  return (
    <div>
      <p className="eyebrow text-[#8b631f]">Your details</p>
      <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
        Profile
      </h1>
      <p className="mt-2 text-sm text-[#6c6253]">Keep your contact information up to date.</p>

      {params.saved && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          <CheckCircle2 size={15} /> Profile updated.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error}
        </p>
      )}
      {params.deletion === "requested" && (
        <p className="mt-4 rounded-lg border border-[#b98b43]/35 bg-[#f7ecd5] px-3 py-2.5 text-xs leading-5 text-[#6b5f4c]" role="status">
          Your deletion request has been recorded. We may contact you to verify it before
          completing the request, subject to legal retention requirements.
        </p>
      )}

      <section className="mt-5 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
          <UserRound size={19} className="text-[#8b631f]" /> Personal information
        </h2>
        <form action={updateProfileAction} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="profile-name" className="field-label">Full name</label>
            <input id="profile-name" name="fullName" defaultValue={profile?.full_name || ""} autoComplete="name" className="field" required />
          </div>
          <div>
            <label htmlFor="profile-phone" className="field-label">Mobile number</label>
            <input id="profile-phone" name="phone" defaultValue={profile?.phone || ""} type="tel" inputMode="tel" autoComplete="tel" className="field" />
          </div>
          <div className="sm:col-span-2">
            <label className="field-label">Email address</label>
            <input value={context.user.email || ""} readOnly disabled className="field opacity-70" />
            <p className="mt-1 text-[0.65rem] text-[#857b6a]">
              Email changes are not available from this page. Contact support if you need to
              update the email on your account.
            </p>
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn-gold">Save changes</button>
          </div>
        </form>
      </section>

      <section className="mt-4 rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
          <KeyRound size={19} className="text-[#8b631f]" /> Password
        </h2>
        <p className="mt-1 text-[0.78rem] leading-5 text-[#5c5548]">
          We will email you a secure link to choose a new password.
        </p>
        <Link href="/forgot-password" className="btn-outline-dark mt-3">Send password reset link</Link>
      </section>

      <section className="mt-4 rounded-xl border border-[#a33a32]/25 bg-[#fff9ec] p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
          <ShieldAlert size={19} className="text-[#a33a32]" /> Account deletion
        </h2>
        {deletionRequested ? (
          <p className="mt-2 flex items-start gap-2 text-[0.78rem] leading-5 text-[#6b5f4c]">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#8b631f]" />
            A deletion request was recorded on {profile?.deletion_requested_at ? formatDate(profile.deletion_requested_at, true) : "the recorded date"}.
            Contact support if you need to cancel it.
          </p>
        ) : (
          <>
            <p className="mt-1 text-[0.78rem] leading-5 text-[#5c5548]">
              Request deletion of your account and personal information. Some order and payment
              records may be retained where required for legal, tax or accounting purposes.
            </p>
            <details className="mt-3">
              <summary className="cursor-pointer text-[0.72rem] font-semibold text-[#8b322b]">
                Request account deletion
              </summary>
              <form action={requestAccountDeletionAction} className="mt-3">
                <label htmlFor="deletion-reason" className="field-label">Reason (optional)</label>
                <textarea id="deletion-reason" name="reason" rows={3} maxLength={1000} className="field resize-y" />
                <button type="submit" className="btn-outline-dark mt-3 !border-[#a33a32]/50 !text-[#8b322b]">
                  Submit deletion request
                </button>
              </form>
            </details>
          </>
        )}
      </section>
    </div>
  );
}
