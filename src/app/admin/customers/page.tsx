import Link from "next/link";
import { Search, ShieldCheck, Users } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import { formatDate, formatINR } from "@/lib/utils";
import { processDeletionRequestAction, updateCustomerRoleAction } from "../actions";

export const metadata = { title: "Customers" };

type SearchParams = Promise<{ q?: string; saved?: string; error?: string }>;

type CustomerRow = {
  user_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  roles: string[] | null;
  joined_at: string;
  order_count: number;
  paid_order_count: number;
  lifetime_paid_paise: number;
  last_order_at: string | null;
};

const errorMessages: Record<string, string> = {
  missing_customer: "Choose a customer first.",
  invalid_role: "That role change is not allowed.",
  self_role: "You cannot change your own roles. Ask another administrator.",
  last_admin: "The store must keep at least one administrator role.",
  role_update_failed: "The role could not be updated.",
  missing_request: "Choose a deletion request first.",
  deletion_update_failed: "The deletion request could not be updated.",
};

export default async function AdminCustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const [supabase, context] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  if (!supabase || !context) return null;

  const [{ data, error }, { data: deletionRequests }] = await Promise.all([
    supabase.rpc("admin_customer_overview", { p_limit: 300 }),
    context.isSuperAdmin
      ? supabase
          .from("user_deletion_requests")
          .select("id, user_id, reason, status, requested_at, reviewed_at, admin_notes")
          .order("requested_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: [] }),
  ]);
  const rows = (data ?? []) as unknown as CustomerRow[];
  const canManageRoles = context.isSuperAdmin;

  const query = (params.q || "").trim().toLowerCase();
  const customers = rows.filter(
    (row) =>
      !query ||
      row.full_name?.toLowerCase().includes(query) ||
      row.email?.toLowerCase().includes(query) ||
      row.phone?.includes(query),
  );

  const lifetime = customers.reduce((sum, row) => sum + Number(row.lifetime_paid_paise || 0), 0);
  const payingCustomers = customers.filter((row) => Number(row.paid_order_count) > 0).length;

  return (
    <div>
      <div>
        <p className="eyebrow text-[#8b631f]">Relationships</p>
        <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
          Customers
        </h1>
        <p className="mt-2 text-sm text-[#6c6253]">
          Accounts, lifetime paid value and store roles. Customers only see their own orders;
          staff and administrators are granted access through <code>user_roles</code>.
        </p>
      </div>

      {params.saved && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          {params.saved === "deletion_updated"
            ? "Account deletion request updated."
            : `Role ${params.saved === "role_granted" ? "granted" : "revoked"}.`}
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {errorMessages[params.error] || "The customer change could not be saved."}
        </p>
      )}
      {error && (
        <p className="mt-4 rounded-lg border border-[#b98b43]/35 bg-[#f7ecd5] p-3.5 text-[0.72rem] leading-5 text-[#6b5f4c]" role="status">
          Customer metrics are unavailable. Apply the latest Supabase migration to enable the
          staff-only overview function.
        </p>
      )}

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <Stat label="Accounts" value={String(customers.length)} detail="Profiles in the store" />
        <Stat label="Paying customers" value={String(payingCustomers)} detail="At least one captured order" />
        <Stat label="Lifetime paid" value={formatINR(lifetime)} detail="Excludes refunded amounts" />
      </div>

      <form className="mt-5 flex flex-wrap items-end gap-2" method="get">
        <div className="w-full sm:min-w-[240px] sm:flex-1">
          <label htmlFor="customer-search" className="field-label">Search</label>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8b631f]" />
            <input id="customer-search" name="q" defaultValue={params.q || ""} placeholder="Name, email or phone" className="field !min-h-[42px] !pl-9" />
          </div>
        </div>
        <button type="submit" className="btn-outline-dark">Apply</button>
      </form>

      {customers.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <Users size={28} className="mx-auto text-[#9b7a3f]" />
          <p className="mt-3 font-display text-2xl text-[#061322]">No matching customers</p>
          <p className="mt-1 text-sm text-[#5c5548]">Accounts are created when a customer signs up.</p>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {customers.map((customer) => {
            const roles = customer.roles ?? [];
            const isSelf = customer.user_id === context.user.id;
            return (
              <section key={customer.user_id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#061322]">
                      {customer.full_name || "Unnamed customer"}
                      {isSelf && <span className="ml-2 text-[0.62rem] font-medium text-[#8b631f]">You</span>}
                    </p>
                    <p className="truncate text-[0.7rem] text-[#7b745f]">
                      {customer.email || "no email"} · {customer.phone || "no phone"} · joined{" "}
                      {formatDate(customer.joined_at)}
                    </p>
                    {customer.last_order_at && (
                      <p className="text-[0.66rem] text-[#857b6a]">
                        Last order {formatDate(customer.last_order_at, true)}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <p className="font-display text-xl text-[#061322]">{formatINR(customer.lifetime_paid_paise || 0)}</p>
                    <p className="text-[0.64rem] text-[#7b745f]">
                      {customer.paid_order_count} paid / {customer.order_count} orders
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#b98b43]/18 pt-3">
                  <span className="badge badge-dark">customer</span>
                  {roles
                    .filter((role) => role !== "customer")
                    .map((role) => (
                      <span key={role} className={`badge ${role === "admin" ? "badge-success" : "badge-gold"}`}>
                        {role}
                      </span>
                    ))}
                  <Link
                    href={`/admin/orders?q=${encodeURIComponent(customer.email || "")}`}
                    className="ml-auto text-[0.68rem] font-semibold text-[#7a561d] hover:text-[#061322]"
                  >
                    View orders →
                  </Link>
                </div>

                {canManageRoles && !isSelf && (
                  <div className="mt-3 grid gap-2 border-t border-[#b98b43]/18 pt-3 sm:grid-cols-2">
                    {(["staff", "admin"] as const).map((role) => {
                      const granted = roles.includes(role);
                      return (
                        <form key={role} action={updateCustomerRoleAction} className="flex items-center justify-between gap-2 rounded-lg border border-[#c99a42]/25 bg-[#fdf6e8] px-3 py-2">
                          <input type="hidden" name="userId" value={customer.user_id} />
                          <input type="hidden" name="role" value={role} />
                          <input type="hidden" name="mode" value={granted ? "revoke" : "grant"} />
                          <span className="flex items-center gap-1.5 text-[0.7rem] text-[#5c5548]">
                            <ShieldCheck size={13} className="text-[#8b631f]" />
                            {role === "admin" ? "Administrator" : "Staff"} access
                          </span>
                          <ConfirmSubmitButton
                            confirmMessage={`${granted ? "Revoke" : "Grant"} ${role} access for ${customer.full_name || customer.email || "this account"}?`}
                            className={`text-[0.68rem] font-semibold ${
                              granted ? "text-[#8b322b] hover:text-[#5f1f1a]" : "text-[#7a561d] hover:text-[#061322]"
                            }`}
                          >
                            {granted ? "Revoke" : "Grant"}
                          </ConfirmSubmitButton>
                        </form>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {canManageRoles && (deletionRequests ?? []).length > 0 && (
        <section className="mt-8">
          <h2 className="font-display text-2xl text-[#061322]">Account deletion requests</h2>
          <p className="mt-1 text-xs text-[#6c6253]">
            Completed requests can optionally anonymize personal profile data while preserving
            orders, payments, refunds, and invoices for accounting history.
          </p>
          <div className="mt-3 space-y-3">
            {(deletionRequests ?? []).map((req: {
              id: string;
              user_id: string;
              reason: string | null;
              status: string;
              requested_at: string;
              reviewed_at: string | null;
              admin_notes: string | null;
            }) => (
              <form
                key={req.id}
                action={processDeletionRequestAction}
                className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4"
              >
                <input type="hidden" name="requestId" value={req.id} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#061322]">
                    User {req.user_id.slice(0, 8)}… · requested {formatDate(req.requested_at, true)}
                  </p>
                  <span className="badge badge-gold">{req.status}</span>
                </div>
                {req.reason && (
                  <p className="mt-1.5 text-xs text-[#5c5548]">Reason: {req.reason}</p>
                )}
                <div className="mt-3 grid gap-2 sm:grid-cols-[160px_1fr_auto] sm:items-end">
                  <div>
                    <label htmlFor={`del-status-${req.id}`} className="field-label">Status</label>
                    <select
                      id={`del-status-${req.id}`}
                      name="status"
                      defaultValue={req.status === "requested" ? "in_review" : req.status}
                      className="field !min-h-[38px]"
                    >
                      <option value="in_review">In review</option>
                      <option value="completed">Completed</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`del-notes-${req.id}`} className="field-label">Admin notes</label>
                    <input
                      id={`del-notes-${req.id}`}
                      name="adminNotes"
                      defaultValue={req.admin_notes || ""}
                      placeholder="Verification or retention notes"
                      className="field !min-h-[38px]"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-[0.7rem] text-[#5c5548]">
                      <input type="checkbox" name="anonymize" value="true" />
                      Anonymize PII
                    </label>
                    <button type="submit" className="btn-dark !min-h-[38px] !px-4 !text-xs">
                      Update
                    </button>
                  </div>
                </div>
              </form>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
      <p className="text-[0.62rem] uppercase tracking-wider text-[#7b745f]">{label}</p>
      <p className="mt-1 font-display text-2xl text-[#061322]">{value}</p>
      <p className="text-[0.62rem] text-[#857b6a]">{detail}</p>
    </div>
  );
}
