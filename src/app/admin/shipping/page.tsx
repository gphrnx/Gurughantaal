import Link from "next/link";
import { redirect } from "next/navigation";
import { Pencil, Plus, Truck } from "lucide-react";
import { ConfirmSubmitButton } from "@/components/admin/confirm-submit-button";
import { indianStates } from "@/lib/indian-states";
import { createAuthClient, getCurrentProfile } from "@/lib/supabase/auth";
import type { ShippingZoneRecord } from "@/lib/types";
import { formatINR } from "@/lib/utils";
import {
  deleteShippingZoneAction,
  saveShippingZoneAction,
  toggleShippingZoneAction,
} from "../actions";

export const metadata = { title: "Shipping & Delivery" };

type SearchParams = Promise<{ edit?: string; saved?: string; error?: string }>;

const errorMessages: Record<string, string> = {
  invalid_name: "Zone name must be between 2 and 100 characters.",
  invalid_pins: "Enter valid 6-digit PIN codes and 1–5 digit PIN prefixes separated by commas.",
  missing_target: "Select at least one state, PIN prefix, exact PIN code, or enable pan-India default.",
  invalid_charges: "Shipping charges, weights, and thresholds must be valid non-negative numbers.",
  save_failed: "The shipping zone could not be saved.",
  update_failed: "The shipping zone could not be updated.",
  delete_failed: "The shipping zone could not be deleted.",
  missing_zone: "Select a shipping zone first.",
};

function paiseToRupeeInput(paise: number | null | undefined) {
  if (paise === null || paise === undefined) return "";
  return (paise / 100).toString();
}

export default async function AdminShippingPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const [supabase, context] = await Promise.all([createAuthClient(), getCurrentProfile()]);
  if (!supabase || !context) return null;
  if (!context.isSuperAdmin) redirect("/admin");

  const [{ data: zonesData }, { data: settingsData }] = await Promise.all([
    supabase
      .from("shipping_zones")
      .select("*")
      .order("is_default", { ascending: true })
      .order("priority", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(100),
    supabase
      .from("store_settings")
      .select("flat_shipping_paise, free_shipping_threshold_paise, min_order_paise, default_estimated_days")
      .eq("id", true)
      .maybeSingle(),
  ]);

  const zones = (zonesData ?? []) as ShippingZoneRecord[];
  const editing = params.edit ? zones.find((zone) => zone.id === params.edit) ?? null : null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[#8b631f]">Fulfilment &amp; Logistics</p>
          <h1 className="mt-1 font-display text-[clamp(2.3rem,4vw,3.2rem)] leading-none text-[#061322]">
            Shipping &amp; Delivery Zones
          </h1>
          <p className="mt-2 text-sm text-[#6c6253]">
            Configure serviceable locations across India, PIN-code &amp; state rules, flat or
            weight-based charges, free-shipping thresholds, minimum orders, and estimated delivery windows.
          </p>
        </div>
        <Link href="/admin/settings" className="btn-outline-dark">
          Store shipping defaults
        </Link>
      </div>

      {settingsData && (
        <div className="mt-4 rounded-xl border border-[#c99a42]/30 bg-[#f7ecd5] px-4 py-3 text-xs text-[#5c5548]">
          Store-wide defaults: Flat{" "}
          <strong className="text-[#061322]">{formatINR(settingsData.flat_shipping_paise ?? 0)}</strong>
          {" · "}
          Free shipping above{" "}
          <strong className="text-[#061322]">
            {(settingsData.free_shipping_threshold_paise ?? 0) > 0
              ? formatINR(settingsData.free_shipping_threshold_paise)
              : "Disabled"}
          </strong>
          {" · "}
          Min order{" "}
          <strong className="text-[#061322]">
            {(settingsData.min_order_paise ?? 0) > 0 ? formatINR(settingsData.min_order_paise) : "None"}
          </strong>
          {settingsData.default_estimated_days ? ` · Est. ${settingsData.default_estimated_days}` : ""}
        </div>
      )}

      {params.saved && (
        <p
          className="mt-4 rounded-lg border border-[#2f6b4f]/25 bg-[#2f6b4f]/8 px-3 py-2.5 text-xs text-[#285b43]"
          role="status"
        >
          Shipping configuration saved.
        </p>
      )}
      {params.error && (
        <p
          className="mt-4 rounded-lg border border-[#a33a32]/25 bg-[#a33a32]/7 px-3 py-2.5 text-xs text-[#8f322b]"
          role="alert"
        >
          {errorMessages[params.error] || "Shipping rule could not be saved."}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
        <form
          key={editing?.id ?? "new"}
          action={saveShippingZoneAction}
          className="h-fit rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-2xl text-[#061322]">
              {editing ? <Pencil size={18} className="text-[#8b631f]" /> : <Plus size={18} className="text-[#8b631f]" />}
              {editing ? `Edit ${editing.name}` : "New shipping zone / rule"}
            </h2>
            {editing && (
              <Link href="/admin/shipping" className="text-xs font-semibold text-[#8b631f] hover:underline">
                Cancel edit
              </Link>
            )}
          </div>

          {editing && <input type="hidden" name="id" value={editing.id} />}

          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="zone-name" className="field-label">Zone / rule name</label>
              <input
                id="zone-name"
                name="name"
                required
                maxLength={100}
                defaultValue={editing?.name ?? ""}
                placeholder="e.g. Delhi NCR (Sample Dev)"
                className="field"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="zone-mode" className="field-label">Rule mode</label>
                <select
                  id="zone-mode"
                  name="ruleMode"
                  defaultValue={editing?.rule_mode ?? "allow"}
                  className="field"
                >
                  <option value="allow">Allow delivery</option>
                  <option value="block">Block delivery (unserviceable)</option>
                </select>
              </div>
              <div>
                <label htmlFor="zone-priority" className="field-label">Priority (lower runs first)</label>
                <input
                  id="zone-priority"
                  name="priority"
                  type="number"
                  min={0}
                  max={10000}
                  defaultValue={editing?.priority ?? 100}
                  className="field"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 text-xs text-[#5c5548]">
                <input
                  type="checkbox"
                  name="active"
                  defaultChecked={editing ? editing.active : true}
                  className="h-4 w-4 accent-[#8b631f]"
                />
                Rule active
              </label>
              <label className="flex items-center gap-2 text-xs text-[#5c5548]">
                <input
                  type="checkbox"
                  name="isDefault"
                  defaultChecked={editing?.is_default ?? false}
                  className="h-4 w-4 accent-[#8b631f]"
                />
                Pan-India fallback (when no specific zone matches)
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="zone-prefixes" className="field-label">PIN prefixes (comma-separated)</label>
                <input
                  id="zone-prefixes"
                  name="pinPrefixes"
                  defaultValue={editing?.pin_prefixes.join(", ") ?? ""}
                  placeholder="110, 201, 122"
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="zone-pincodes" className="field-label">Exact 6-digit PINs (comma-separated)</label>
                <input
                  id="zone-pincodes"
                  name="pinCodes"
                  defaultValue={editing?.pin_codes.join(", ") ?? ""}
                  placeholder="110001, 400001"
                  className="field"
                />
              </div>
            </div>

            <div>
              <p className="field-label">States / Union Territories</p>
              <div className="mt-1 grid max-h-36 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-[#c99a42]/25 bg-white/75 p-2.5 sm:grid-cols-2">
                {indianStates.map((st) => (
                  <label key={st} className="flex items-center gap-2 text-xs text-[#5c5548]">
                    <input
                      type="checkbox"
                      name="states"
                      value={st}
                      defaultChecked={editing?.states.includes(st) ?? false}
                      className="h-3.5 w-3.5 accent-[#8b631f]"
                    />
                    <span className="truncate">{st}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="zone-charge-type" className="field-label">Charge calculation</label>
                <select
                  id="zone-charge-type"
                  name="chargeType"
                  defaultValue={editing?.charge_type ?? "flat"}
                  className="field"
                >
                  <option value="flat">Flat rate</option>
                  <option value="weight_based">Weight-based (grams)</option>
                </select>
              </div>
              <div>
                <label htmlFor="zone-flat-charge" className="field-label">Flat shipping charge (₹)</label>
                <input
                  id="zone-flat-charge"
                  name="flatChargeRupees"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={editing ? paiseToRupeeInput(editing.flat_charge_paise) : "49"}
                  className="field"
                />
              </div>
            </div>

            <div className="rounded-lg border border-[#c99a42]/25 bg-[#f7ecd5]/65 p-3">
              <p className="text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-[#7a571e]">
                Weight-based rate settings
              </p>
              <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="zone-base-weight" className="field-label">Base weight up to (g)</label>
                  <input
                    id="zone-base-weight"
                    name="baseWeightGrams"
                    type="number"
                    min={1}
                    defaultValue={editing?.base_weight_grams ?? 500}
                    className="field"
                  />
                </div>
                <div>
                  <label htmlFor="zone-base-charge" className="field-label">Base charge (₹)</label>
                  <input
                    id="zone-base-charge"
                    name="baseChargeRupees"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={editing ? paiseToRupeeInput(editing.base_charge_paise) : "59"}
                    className="field"
                  />
                </div>
                <div>
                  <label htmlFor="zone-add-weight" className="field-label">Additional slab (g)</label>
                  <input
                    id="zone-add-weight"
                    name="additionalWeightGrams"
                    type="number"
                    min={1}
                    defaultValue={editing?.additional_weight_grams ?? 500}
                    className="field"
                  />
                </div>
                <div>
                  <label htmlFor="zone-add-charge" className="field-label">Per additional slab (₹)</label>
                  <input
                    id="zone-add-charge"
                    name="additionalChargeRupees"
                    type="number"
                    min={0}
                    step="0.01"
                    defaultValue={editing ? paiseToRupeeInput(editing.additional_charge_paise) : "25"}
                    className="field"
                  />
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="zone-free-threshold" className="field-label">Free shipping above (₹)</label>
                <input
                  id="zone-free-threshold"
                  name="freeShippingThresholdRupees"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={editing ? paiseToRupeeInput(editing.free_shipping_threshold_paise) : ""}
                  placeholder="Blank = store default"
                  className="field"
                />
              </div>
              <div>
                <label htmlFor="zone-min-order" className="field-label">Minimum order (₹)</label>
                <input
                  id="zone-min-order"
                  name="minOrderRupees"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={editing ? paiseToRupeeInput(editing.min_order_paise) : "0"}
                  className="field"
                />
              </div>
            </div>

            <div>
              <label htmlFor="zone-est-days" className="field-label">Estimated delivery duration</label>
              <input
                id="zone-est-days"
                name="estimatedDays"
                maxLength={80}
                defaultValue={editing?.estimated_days ?? ""}
                placeholder="e.g. 2–4 business days (est.)"
                className="field"
              />
            </div>

            <button type="submit" className="btn-gold w-full">
              {editing ? "Update shipping zone" : "Create shipping zone"}
            </button>
          </div>
        </form>

        <div className="space-y-3">
          {zones.length === 0 ? (
            <div className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-8 text-center">
              <Truck size={26} className="mx-auto text-[#8b631f]" />
              <p className="mt-3 text-sm text-[#5c5548]">
                No shipping zones configured yet. Store-wide default shipping settings apply until
                you add a zone.
              </p>
            </div>
          ) : (
            zones.map((zone) => (
              <div
                key={zone.id}
                className="rounded-xl border border-[#c99a42]/30 bg-[#fff9ec] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-xl font-semibold text-[#061322]">
                        {zone.name}
                      </span>
                      <span className={`badge ${zone.rule_mode === "block" ? "badge-danger" : "badge-success"}`}>
                        {zone.rule_mode === "block" ? "Block" : "Allow"}
                      </span>
                      <span className={`badge ${zone.active ? "badge-gold" : "badge-danger"}`}>
                        {zone.active ? "Active" : "Inactive"}
                      </span>
                      {zone.is_default && <span className="badge badge-gold">Default fallback</span>}
                    </div>
                    <p className="mt-1 text-xs text-[#5c5548]">
                      Priority {zone.priority}
                      {zone.rule_mode === "allow" && (
                        <>
                          {" · "}
                          {zone.charge_type === "weight_based"
                            ? `Weight-based: ${formatINR(zone.base_charge_paise)} up to ${zone.base_weight_grams}g + ${formatINR(zone.additional_charge_paise)}/${zone.additional_weight_grams}g`
                            : `Flat: ${formatINR(zone.flat_charge_paise)}`}
                        </>
                      )}
                    </p>
                    <p className="mt-1 text-[0.72rem] text-[#766b59]">
                      {zone.free_shipping_threshold_paise !== null
                        ? zone.free_shipping_threshold_paise > 0
                          ? `Free shipping ≥ ${formatINR(zone.free_shipping_threshold_paise)}`
                          : "No free shipping"
                        : "Free shipping: Store default"}
                      {zone.min_order_paise > 0 ? ` · Min order ${formatINR(zone.min_order_paise)}` : ""}
                      {zone.estimated_days ? ` · ${zone.estimated_days}` : ""}
                    </p>
                    <div className="mt-1.5 space-y-0.5 text-[0.7rem] text-[#6c6253]">
                      {zone.states.length > 0 && (
                        <p>
                          <strong className="text-[#061322]">States:</strong> {zone.states.join(", ")}
                        </p>
                      )}
                      {zone.pin_prefixes.length > 0 && (
                        <p>
                          <strong className="text-[#061322]">PIN prefixes:</strong> {zone.pin_prefixes.join(", ")}
                        </p>
                      )}
                      {zone.pin_codes.length > 0 && (
                        <p>
                          <strong className="text-[#061322]">Exact PINs:</strong> {zone.pin_codes.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/shipping?edit=${zone.id}`}
                      className="rounded-lg border border-[#c99a42]/45 px-2.5 py-1 text-xs font-semibold text-[#6f4d1e] hover:bg-[#c99a42]/12"
                    >
                      Edit
                    </Link>
                    <form action={toggleShippingZoneAction}>
                      <input type="hidden" name="id" value={zone.id} />
                      <input type="hidden" name="nextActive" value={zone.active ? "false" : "true"} />
                      <button
                        type="submit"
                        className="rounded-lg border border-[#c99a42]/45 px-2.5 py-1 text-xs font-semibold text-[#061322] hover:bg-[#c99a42]/12"
                      >
                        {zone.active ? "Deactivate" : "Activate"}
                      </button>
                    </form>
                    <form action={deleteShippingZoneAction}>
                      <input type="hidden" name="id" value={zone.id} />
                      <ConfirmSubmitButton
                        confirmMessage={`Delete shipping zone "${zone.name}"?`}
                        className="rounded-lg border border-[#a33a32]/35 px-2.5 py-1 text-xs font-semibold text-[#8f322b] hover:bg-[#a33a32]/10"
                      >
                        Delete
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
