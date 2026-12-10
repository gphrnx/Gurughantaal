import Link from "next/link";
import { CheckCircle2, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { AddressFields, type AddressRecord } from "@/components/account/address-fields";
import { createAuthClient } from "@/lib/supabase/auth";
import {
  deleteAddressAction,
  saveAddressAction,
  setDefaultAddressAction,
} from "../actions";

export const metadata = {
  title: "Saved Addresses",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ saved?: string; deleted?: string; error?: string }>;

export default async function AddressesPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const supabase = await createAuthClient();
  if (!supabase) return null;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("addresses")
    .select("id, label, recipient_name, phone, line1, line2, landmark, city, state, postal_code, country, is_default")
    .eq("user_id", user.id)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: false });

  const addresses = (data ?? []) as AddressRecord[];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Delivery</p>
          <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
            Saved Addresses
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">Manage the addresses available at checkout.</p>
        </div>
      </div>

      {params.saved && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          <CheckCircle2 size={15} /> Address saved.
        </p>
      )}
      {params.deleted && (
        <p className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]" role="status">
          Address removed.
        </p>
      )}
      {params.error && (
        <p className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]" role="alert">
          {params.error}
        </p>
      )}

      {addresses.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[#c99a42]/40 bg-[#fff9ec] p-8 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-[#c99a42]/40 text-[#9b7a3f]">
            <MapPin size={24} strokeWidth={1.3} />
          </span>
          <h2 className="mt-3 font-display text-2xl text-[#061322]">No saved addresses</h2>
          <p className="mt-1 text-sm text-[#5c5548]">Add an address below to speed up future checkouts.</p>
        </div>
      ) : (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {addresses.map((address) => (
            <li key={address.id} className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="flex items-center gap-2 font-display text-xl text-[#061322]">
                    {address.recipient_name}
                    {address.is_default && <span className="badge badge-success">Default</span>}
                  </p>
                  {address.label && <p className="text-[0.68rem] uppercase tracking-wider text-[#8b631f]">{address.label}</p>}
                </div>
              </div>
              <address className="mt-2 text-[0.78rem] not-italic leading-5 text-[#5c5548]">
                {address.line1}
                {address.line2 ? <>, {address.line2}</> : null}
                {address.landmark ? <>, near {address.landmark}</> : null}
                <br />
                {address.city}, {address.state} {address.postal_code}
                <br />
                {address.phone}
              </address>
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#b98b43]/18 pt-3">
                <details className="group w-full">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 text-[0.7rem] font-semibold text-[#7a561d] hover:text-[#061322] [&::-webkit-details-marker]:hidden">
                    <Pencil size={13} /> Edit
                  </summary>
                  <form action={saveAddressAction} className="mt-3">
                    <input type="hidden" name="id" value={address.id} />
                    <AddressFields address={address} />
                    <button type="submit" className="btn-gold mt-3">Save changes</button>
                  </form>
                </details>
                {!address.is_default && (
                  <form action={setDefaultAddressAction}>
                    <input type="hidden" name="id" value={address.id} />
                    <button type="submit" className="inline-flex items-center gap-1.5 text-[0.7rem] font-semibold text-[#6f5a36] hover:text-[#061322]">
                      <Star size={13} /> Make default
                    </button>
                  </form>
                )}
                <form action={deleteAddressAction} className="ml-auto">
                  <input type="hidden" name="id" value={address.id} />
                  <button type="submit" className="inline-flex items-center gap-1.5 text-[0.7rem] font-semibold text-[#8b322b] hover:underline">
                    <Trash2 size={13} /> Remove
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      )}

      <details className="mt-5 rounded-xl border border-[#c99a42]/35 bg-[#fff9ec] p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-display text-2xl text-[#061322] [&::-webkit-details-marker]:hidden">
          <Plus size={20} className="text-[#8b631f]" /> Add a new address
        </summary>
        <form action={saveAddressAction} className="mt-4">
          <AddressFields />
          <button type="submit" className="btn-gold mt-4">Save address</button>
        </form>
      </details>

      <p className="mt-4 text-[0.7rem] text-[#857b6a]">
        Need to update your account details?{" "}
        <Link href="/account/profile" className="link-gold">Go to profile</Link>.
      </p>
    </div>
  );
}
