import { indianStates } from "@/lib/indian-states";

export type AddressRecord = {
  id: string;
  label: string | null;
  recipient_name: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  is_default: boolean;
};

export function AddressFields({ address }: { address?: AddressRecord }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label htmlFor={`label-${address?.id || "new"}`} className="field-label">Label (optional)</label>
        <input id={`label-${address?.id || "new"}`} name="label" defaultValue={address?.label || ""} placeholder="Home, Office…" className="field" />
      </div>
      <div>
        <label htmlFor={`recipient-${address?.id || "new"}`} className="field-label">Recipient name</label>
        <input id={`recipient-${address?.id || "new"}`} name="recipientName" defaultValue={address?.recipient_name || ""} autoComplete="name" className="field" required />
      </div>
      <div>
        <label htmlFor={`phone-${address?.id || "new"}`} className="field-label">Phone</label>
        <input id={`phone-${address?.id || "new"}`} name="phone" defaultValue={address?.phone || ""} type="tel" inputMode="tel" autoComplete="tel" className="field" required />
      </div>
      <div>
        <label htmlFor={`pin-${address?.id || "new"}`} className="field-label">PIN code</label>
        <input id={`pin-${address?.id || "new"}`} name="postalCode" defaultValue={address?.postal_code || ""} inputMode="numeric" maxLength={6} autoComplete="postal-code" className="field" required />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`line1-${address?.id || "new"}`} className="field-label">Address line 1</label>
        <input id={`line1-${address?.id || "new"}`} name="line1" defaultValue={address?.line1 || ""} autoComplete="address-line1" className="field" required />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`line2-${address?.id || "new"}`} className="field-label">Address line 2 (optional)</label>
        <input id={`line2-${address?.id || "new"}`} name="line2" defaultValue={address?.line2 || ""} autoComplete="address-line2" className="field" />
      </div>
      <div>
        <label htmlFor={`landmark-${address?.id || "new"}`} className="field-label">Landmark (optional)</label>
        <input id={`landmark-${address?.id || "new"}`} name="landmark" defaultValue={address?.landmark || ""} className="field" />
      </div>
      <div>
        <label htmlFor={`city-${address?.id || "new"}`} className="field-label">City</label>
        <input id={`city-${address?.id || "new"}`} name="city" defaultValue={address?.city || ""} autoComplete="address-level2" className="field" required />
      </div>
      <div className="sm:col-span-2">
        <label htmlFor={`state-${address?.id || "new"}`} className="field-label">State</label>
        <select id={`state-${address?.id || "new"}`} name="state" defaultValue={address?.state || ""} autoComplete="address-level1" className="field" required>
          <option value="">Select state</option>
          {indianStates.map((state) => (
            <option key={state} value={state}>{state}</option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-[0.75rem] text-[#5c5548] sm:col-span-2">
        <input type="checkbox" name="isDefault" defaultChecked={address?.is_default || false} className="h-4 w-4 accent-[#8b631f]" />
        Use as my default delivery address
      </label>
    </div>
  );
}
