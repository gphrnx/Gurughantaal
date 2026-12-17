import Link from "next/link";
import { AlertTriangle, CheckCircle2, ExternalLink, Settings, ShieldAlert } from "lucide-react";
import { INDIAN_STATE_GST_CODES, indianStates } from "@/lib/indian-states";
import { emailConfigured, env, razorpayConfigured, supabaseConfigured } from "@/lib/env";
import { getCurrentProfile, createAuthClient } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import { updateSettingsAction } from "../actions";

export const metadata = { title: "Store settings" };

type SearchParams = Promise<{ saved?: string; error?: string }>;

type SettingsRecord = {
  business_name: string;
  logo_url: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  bulk_email: string | null;
  business_address: string | null;
  business_hours: string | null;
  gstin: string | null;
  flat_shipping_paise: number;
  free_shipping_threshold_paise: number;
  min_order_paise: number;
  default_estimated_days: string | null;
  announcement_banner: string | null;
  tax_config: Record<string, unknown> | null;
  social_links: Record<string, string> | null;
  updated_at: string;
};

export default async function AdminSettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const context = await getCurrentProfile();
  const supabase = await createAuthClient();
  if (!context || !supabase) return null;

  const { data } = await supabase
    .from("store_settings")
    .select(
      "business_name, logo_url, contact_phone, contact_email, bulk_email, business_address, business_hours, gstin, flat_shipping_paise, free_shipping_threshold_paise, min_order_paise, default_estimated_days, announcement_banner, tax_config, social_links, updated_at",
    )
    .eq("id", true)
    .maybeSingle();

  const settings = data as SettingsRecord | null;
  const canEdit = context.isSuperAdmin;
  const defaultTaxRate = Number(settings?.tax_config?.default_tax_rate_bps ?? 1200) / 100;
  const sellerState =
    typeof settings?.tax_config?.seller_state === "string" ? settings.tax_config.seller_state : "";
  const razorpayMode = !razorpayConfigured
    ? "Not configured"
    : env.RAZORPAY_KEY_ID?.startsWith("rzp_live_")
      ? "Live Mode"
      : "Test Mode";
  const gstReady = Boolean(settings?.gstin?.trim() && sellerState);

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Configuration</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Store Settings
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Business contact details, shipping charges and the storefront announcement.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Settings saved.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error === "invalid_email"
            ? "Enter valid contact and bulk email addresses."
            : params.error === "invalid_gstin"
              ? "Enter a valid 15-character Indian GSTIN (e.g. 07ABCDE1234F1Z5) or leave blank."
              : params.error === "gstin_state_mismatch"
                ? "The GSTIN state code (first 2 digits) does not match the selected seller registered state."
                : params.error === "invalid_logo_url"
                  ? "The logo URL must be a complete http(s) address."
                  : params.error === "invalid_shipping"
                    ? "Shipping charge and free-shipping threshold must be valid non-negative integers."
                    : "Settings could not be saved."}
        </p>
      )}

      {!canEdit && (
        <p className="mt-4 flex items-start gap-2 rounded-lg border border-[#b98b43]/35 bg-[#f7ecd5] p-3.5 text-[0.72rem] leading-5 text-[#6b5f4c]">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[#8b631f]" />
          Settings are read-only for staff accounts. An administrator role is required to make
          changes.
        </p>
      )}

      <form action={updateSettingsAction} className="mt-5 space-y-5">
        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
            <Settings size={19} className="text-[#8b631f]" /> Business details
          </h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            These values are stored in the database. Public contact details also come from
            environment variables until they are finalised here.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Business name" name="businessName" defaultValue={settings?.business_name || "Vasudhaiva"} disabled={!canEdit} />
            <Field label="Contact phone" name="contactPhone" defaultValue={settings?.contact_phone || ""} disabled={!canEdit} />
            <Field label="Contact email" name="contactEmail" type="email" defaultValue={settings?.contact_email || ""} disabled={!canEdit} />
            <Field label="Bulk / wholesale email" name="bulkEmail" type="email" defaultValue={settings?.bulk_email || ""} disabled={!canEdit} />
            <Field label="GSTIN" name="gstin" defaultValue={settings?.gstin || ""} disabled={!canEdit} />
            <Field label="Business hours" name="businessHours" defaultValue={settings?.business_hours || ""} disabled={!canEdit} />
            <div className="sm:col-span-2">
              <label htmlFor="logoUrl" className="field-label">Brand logo URL</label>
              <input id="logoUrl" name="logoUrl" type="url" defaultValue={settings?.logo_url || ""} className="field" disabled={!canEdit} placeholder="https://…/logo.png" />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">
                Leave blank to use the bundled Vasudhaiva logo. Use a Supabase Storage URL or a
                path under <code>/assets/</code>.
              </p>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="businessAddress" className="field-label">Business address</label>
              <textarea id="businessAddress" name="businessAddress" rows={2} defaultValue={settings?.business_address || ""} className="field resize-y" disabled={!canEdit} />
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl text-[#061322]">Shipping & announcement</h2>
            <Link href="/admin/shipping" className="text-xs font-semibold text-[#8b631f] hover:underline">
              Manage shipping zones &amp; rules →
            </Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="flatShipping" className="field-label">Flat shipping charge (paise)</label>
              <input id="flatShipping" name="flatShippingPaise" type="number" min={0} defaultValue={settings?.flat_shipping_paise ?? 0} className="field" disabled={!canEdit} />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">100 paise = ₹1</p>
            </div>
            <div>
              <label htmlFor="freeShipping" className="field-label">Free shipping threshold (paise)</label>
              <input id="freeShipping" name="freeShippingThresholdPaise" type="number" min={0} defaultValue={settings?.free_shipping_threshold_paise ?? 0} className="field" disabled={!canEdit} />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">Set 0 to disable the threshold.</p>
            </div>
            <div>
              <label htmlFor="minOrder" className="field-label">Minimum order value (paise)</label>
              <input id="minOrder" name="minOrderPaise" type="number" min={0} defaultValue={settings?.min_order_paise ?? 0} className="field" disabled={!canEdit} />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">Set 0 for no store-wide minimum order.</p>
            </div>
            <div>
              <label htmlFor="defaultEstimatedDays" className="field-label">Default estimated delivery duration</label>
              <input id="defaultEstimatedDays" name="defaultEstimatedDays" defaultValue={settings?.default_estimated_days || ""} placeholder="e.g. 4–7 business days (est.)" className="field" disabled={!canEdit} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="announcement" className="field-label">Announcement banner</label>
              <input id="announcement" name="announcementBanner" defaultValue={settings?.announcement_banner || ""} className="field" disabled={!canEdit} />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">
                Leave blank to hide. Do not promise discounts or delivery terms that are not
                operationally confirmed.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="font-display text-2xl text-[#061322]">Tax configuration</h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            Variant-level GST rates always take precedence. This default is applied to newly
            created pack variants and shown in the admin.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="defaultTaxRate" className="field-label">Default GST rate (%)</label>
              <input
                id="defaultTaxRate"
                name="defaultTaxRatePercent"
                type="number"
                min={0}
                max={50}
                step="0.01"
                defaultValue={defaultTaxRate}
                className="field"
                disabled={!canEdit}
              />
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">Stored as basis points; maximum 50%.</p>
            </div>
            <div className="flex items-end pb-2 text-[0.75rem] text-[#5c5548]">
              <label className="flex items-center gap-2 opacity-80">
                <input type="checkbox" checked readOnly disabled className="h-4 w-4 accent-[#8b631f]" />
                Catalogue prices include GST (required for India MVP)
              </label>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="sellerState" className="field-label">Seller registered state (for CGST+SGST vs IGST)</label>
              <select
                id="sellerState"
                name="sellerState"
                defaultValue={sellerState}
                className="field"
                disabled={!canEdit}
              >
                <option value="">Not configured</option>
                {indianStates.map((st) => (
                  <option key={st} value={st}>
                    {st} ({INDIAN_STATE_GST_CODES[st]})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[0.62rem] text-[#857b6a]">
                Required alongside GSTIN before statutory GST tax invoices can be issued.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="font-display text-2xl text-[#061322]">Integrations &amp; operational readiness</h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            Live status of external services and statutory requirements. Secrets are configured via server environment variables.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <StatusTile
              label="Database (Supabase)"
              ok={supabaseConfigured}
              status={supabaseConfigured ? "Configured" : "Not configured"}
              detail={supabaseConfigured ? "Auth, RLS and service-role connected." : "Requires SUPABASE env vars."}
            />
            <StatusTile
              label="Payments (Razorpay)"
              ok={razorpayConfigured}
              status={razorpayMode}
              detail={razorpayConfigured ? "Payment initiation and webhook signature verification active." : "Requires RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET in .env.local."}
            />
            <StatusTile
              label="Transactional Email (Resend)"
              ok={emailConfigured}
              status={emailConfigured ? "Configured" : "Not configured"}
              detail={emailConfigured ? "Order, refund and low-stock alert emails enabled." : "Requires RESEND_API_KEY & EMAIL_FROM in .env.local."}
            />
            <StatusTile
              label="Statutory GST Invoices"
              ok={gstReady}
              status={gstReady ? "Ready" : "Incomplete"}
              detail={gstReady ? `GSTIN and seller state (${sellerState}) configured.` : "Set GSTIN and Seller state above; order receipts remain available."}
            />
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="font-display text-2xl text-[#061322]">Legal &amp; policy pages</h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            Public storefront policy routes served to customers.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {[
              { href: "/policies/privacy", label: "Privacy Policy" },
              { href: "/policies/terms", label: "Terms & Conditions" },
              { href: "/policies/shipping", label: "Shipping Policy" },
              { href: "/policies/returns", label: "Return & Refund Policy" },
              { href: "/policies/cancellation", label: "Cancellation Policy" },
              { href: "/contact", label: "Contact Page" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#c99a42]/35 bg-[#fdf6e8] px-3 py-2 text-xs font-semibold text-[#061322] hover:border-[#c99a42]"
              >
                {item.label} <ExternalLink size={12} className="text-[#8b631f]" />
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5">
          <h2 className="font-display text-2xl text-[#061322]">Social links</h2>
          <p className="mt-1 text-[0.7rem] text-[#857b6a]">
            Only complete http(s) URLs are stored. Blank fields are hidden from the storefront.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Instagram" name="socialInstagram" type="url" defaultValue={settings?.social_links?.instagram || ""} disabled={!canEdit} />
            <Field label="Facebook" name="socialFacebook" type="url" defaultValue={settings?.social_links?.facebook || ""} disabled={!canEdit} />
            <Field label="YouTube" name="socialYoutube" type="url" defaultValue={settings?.social_links?.youtube || ""} disabled={!canEdit} />
            <Field label="X (Twitter)" name="socialX" type="url" defaultValue={settings?.social_links?.x || ""} disabled={!canEdit} />
          </div>
        </section>

        {canEdit && (
          <button type="submit" className="btn-gold">Save settings</button>
        )}
      </form>

      {settings?.updated_at && (
        <p className="mt-4 text-[0.68rem] text-[#857b6a]">
          Last updated {formatDate(settings.updated_at, true)}.
        </p>
      )}
    </div>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  disabled = false,
}: {
  label: string;
  name: string;
  defaultValue: string;
  type?: string;
  disabled?: boolean;
}) {
  return (
    <div>
      <label htmlFor={name} className="field-label">{label}</label>
      <input id={name} name={name} type={type} defaultValue={defaultValue} className="field" disabled={disabled} />
    </div>
  );
}

function StatusTile({
  label,
  ok,
  status,
  detail,
}: {
  label: string;
  ok: boolean;
  status: string;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[#061322]">{label}</p>
        <span className={`inline-flex items-center gap-1 text-[0.68rem] font-semibold ${ok ? "text-[#285b43]" : "text-[#8b631f]"}`}>
          {ok ? <CheckCircle2 size={13} /> : <ShieldAlert size={13} />}
          {status}
        </span>
      </div>
      <p className="mt-1 text-[0.68rem] leading-4 text-[#6b5f4c]">{detail}</p>
    </div>
  );
}
