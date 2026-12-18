import Link from "next/link";
import { Mail, Search } from "lucide-react";
import { createAuthClient } from "@/lib/supabase/auth";
import { formatDate } from "@/lib/utils";
import { updateEnquiryAction } from "../actions";

export const metadata = { title: "Enquiries" };

type SearchParams = Promise<{ status?: string; q?: string; saved?: string; error?: string }>;

const statuses = ["new", "in_progress", "resolved", "closed", "spam"] as const;

type Enquiry = {
  id: string;
  reference: string;
  full_name: string;
  email: string;
  phone: string;
  enquiry_type: string;
  message: string;
  status: string;
  internal_notes: string | null;
  created_at: string;
};

export default async function AdminEnquiriesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;

  const status = statuses.includes((params.status || "") as (typeof statuses)[number])
    ? params.status!
    : "all";

  let query = supabase
    .from("contact_enquiries")
    .select("id, reference, full_name, email, phone, enquiry_type, message, status, internal_notes, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (status !== "all") query = query.eq("status", status);

  const { data } = await query;
  const search = (params.q || "").trim().toLowerCase();
  const enquiries = ((data ?? []) as Enquiry[]).filter(
    (enquiry) =>
      !search ||
      enquiry.reference.toLowerCase().includes(search) ||
      enquiry.full_name.toLowerCase().includes(search) ||
      enquiry.email.toLowerCase().includes(search) ||
      enquiry.message.toLowerCase().includes(search),
  );

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Customer care</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Enquiries
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Product, order, bulk and distributorship messages submitted through the storefront.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Enquiry updated.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          The enquiry could not be updated.
        </p>
      )}

      <form className="mt-5 flex flex-wrap items-end gap-2" method="get">
        <div className="w-full sm:min-w-[220px] sm:flex-1">
          <label htmlFor="enquiry-search" className="field-label">Search</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input id="enquiry-search" name="q" defaultValue={params.q || ""} placeholder="Reference, name, email or message" className="field !min-h-[42px] !pl-9" />
          </div>
        </div>
        <div>
          <label htmlFor="enquiry-status" className="field-label">Status</label>
          <select id="enquiry-status" name="status" defaultValue={status} className="field !min-h-[42px]">
            <option value="all">All</option>
            {statuses.map((entry) => (
              <option key={entry} value={entry}>{entry.replaceAll("_", " ")}</option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn-outline-dark">Apply</button>
      </form>

      {enquiries.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <Mail size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No matching enquiries</p>
          <p className="mt-1 text-sm text-[#5c5548]">
            Messages from the contact and bulk-order forms appear here.
          </p>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {enquiries.map((enquiry) => (
            <li key={enquiry.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-[#061322]">
                    {enquiry.full_name}{" "}
                    <span className="text-[0.68rem] font-normal text-[#7b745f]">· {enquiry.reference}</span>
                  </p>
                  <p className="text-[0.68rem] text-[#7b745f]">
                    {enquiry.email} · {enquiry.phone} · {enquiry.enquiry_type}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`badge ${enquiry.status === "new" ? "badge-gold" : enquiry.status === "resolved" ? "badge-success" : "badge-dark"}`}>
                    {enquiry.status.replaceAll("_", " ")}
                  </span>
                  <span className="text-[0.66rem] text-[#857b6a]">{formatDate(enquiry.created_at, true)}</span>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap rounded-lg bg-[#f7ecd5] p-3 text-[0.75rem] leading-6 text-[#5c5548]">
                {enquiry.message}
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <a href={`mailto:${enquiry.email}?subject=${encodeURIComponent(`Re: ${enquiry.reference} — Vasudhaiva`)}`} className="btn-outline-dark !min-h-8 !px-3 !text-[0.66rem]">
                  Reply by email
                </a>
                <form action={updateEnquiryAction} className="flex flex-1 flex-wrap items-end gap-2">
                  <input type="hidden" name="id" value={enquiry.id} />
                  <div>
                    <label htmlFor={`status-${enquiry.id}`} className="field-label">Status</label>
                    <select id={`status-${enquiry.id}`} name="status" defaultValue={enquiry.status} className="field !min-h-[34px] !py-1 !text-[0.7rem]">
                      {statuses.map((entry) => (
                        <option key={entry} value={entry}>{entry.replaceAll("_", " ")}</option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-[180px] flex-1">
                    <label htmlFor={`notes-${enquiry.id}`} className="field-label">Internal note</label>
                    <input id={`notes-${enquiry.id}`} name="internalNotes" defaultValue={enquiry.internal_notes || ""} className="field !min-h-[34px] !text-[0.7rem]" />
                  </div>
                  <button type="submit" className="btn-dark !min-h-[34px] !px-3 !text-[0.66rem]">Save</button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-4 text-[0.68rem] text-[#857b6a]">
        Need the public form?{" "}
        <Link href="/contact" target="_blank" className="link-gold">Open contact page</Link>.
      </p>
    </div>
  );
}
