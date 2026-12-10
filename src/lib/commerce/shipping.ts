export type ShippingZoneRule = {
  name: string;
  mode: "allow" | "block";
  pinPrefixes?: string[];
  pinCodes?: string[];
  estimatedDays?: string;
};

export type ShippingServiceabilityResult = {
  serviceable: boolean | null;
  zoneName?: string;
  estimatedDays?: string;
  message: string;
};

function matchesRule(pinCode: string, rule: ShippingZoneRule): boolean {
  if (Array.isArray(rule.pinCodes) && rule.pinCodes.includes(pinCode)) {
    return true;
  }
  if (
    Array.isArray(rule.pinPrefixes) &&
    rule.pinPrefixes.some((prefix) => prefix && pinCode.startsWith(prefix.trim()))
  ) {
    return true;
  }
  return false;
}

/**
 * Evaluates a 6-digit Indian PIN code against operator-configured `store_settings.shipping_zones`.
 * Never treats a syntactically valid PIN code as proof of serviceability when no rules exist.
 */
export function evaluatePinServiceability(
  pinCode: string,
  rawZones: unknown,
): ShippingServiceabilityResult {
  if (!/^[1-9][0-9]{5}$/.test(pinCode)) {
    return {
      serviceable: false,
      message: "Enter a valid six-digit Indian PIN code.",
    };
  }

  const zones = Array.isArray(rawZones)
    ? (rawZones.filter(
        (z): z is ShippingZoneRule =>
          Boolean(z) &&
          typeof z === "object" &&
          ("mode" in z ? z.mode === "allow" || z.mode === "block" : false),
      ) as ShippingZoneRule[])
    : [];

  if (zones.length === 0) {
    return {
      serviceable: null,
      message:
        "Delivery availability is not configured for PIN-code lookup yet. Confirm at checkout or contact support.",
    };
  }

  for (const rule of zones) {
    if (rule.mode === "block" && matchesRule(pinCode, rule)) {
      return {
        serviceable: false,
        zoneName: rule.name,
        message: `Delivery is currently unavailable for PIN code ${pinCode}.`,
      };
    }
  }

  const allowRules = zones.filter((z) => z.mode === "allow");
  if (allowRules.length === 0) {
    return {
      serviceable: null,
      message:
        "No deliverable PIN-code regions are configured yet. Delivery availability will be confirmed before dispatch.",
    };
  }

  for (const rule of allowRules) {
    if (matchesRule(pinCode, rule)) {
      return {
        serviceable: true,
        zoneName: rule.name,
        estimatedDays: rule.estimatedDays,
        message: rule.estimatedDays
          ? `Delivery available to ${pinCode} (${rule.name}, est. ${rule.estimatedDays}).`
          : `Delivery available to ${pinCode} (${rule.name}).`,
      };
    }
  }

  return {
    serviceable: false,
    message: `Delivery is not yet configured for PIN code ${pinCode}.`,
  };
}

export function isValidIndianPin(pinCode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pinCode.trim());
}

export function inferIndianStateFromPin(pinCode: string): string | null {
  const pin = pinCode.trim();
  if (!isValidIndianPin(pin)) return null;
  const p2 = Number.parseInt(pin.slice(0, 2), 10);
  const p3 = Number.parseInt(pin.slice(0, 3), 10);

  if (p2 === 11) return "Delhi";
  if (p2 === 12 || p2 === 13) return "Haryana";
  if (p3 === 160) return "Chandigarh";
  if (p2 >= 14 && p2 <= 16) return "Punjab";
  if (p2 === 17) return "Himachal Pradesh";
  if (p3 === 194) return "Ladakh";
  if (p2 === 18 || p2 === 19) return "Jammu and Kashmir";
  if ([244, 246, 247, 248, 249, 262, 263].includes(p3)) return "Uttarakhand";
  if (p2 >= 20 && p2 <= 28) return "Uttar Pradesh";
  if (p2 >= 30 && p2 <= 34) return "Rajasthan";
  if (p3 === 396) return "Dadra and Nagar Haveli and Daman and Diu";
  if (p2 >= 36 && p2 <= 39) return "Gujarat";
  if (p3 === 403) return "Goa";
  if (p2 >= 40 && p2 <= 44) return "Maharashtra";
  if (p2 >= 45 && p2 <= 48) return "Madhya Pradesh";
  if (p2 === 49) return "Chhattisgarh";
  if (p2 === 50) return "Telangana";
  if (p2 >= 51 && p2 <= 53) return "Andhra Pradesh";
  if (p2 >= 56 && p2 <= 59) return "Karnataka";
  if (p3 === 605) return "Puducherry";
  if (p2 >= 60 && p2 <= 64) return "Tamil Nadu";
  if (p3 === 682) return "Lakshadweep";
  if (p2 >= 67 && p2 <= 69) return "Kerala";
  if (p3 === 737) return "Sikkim";
  if (p3 === 744) return "Andaman and Nicobar Islands";
  if (p2 >= 70 && p2 <= 74) return "West Bengal";
  if (p2 >= 75 && p2 <= 77) return "Odisha";
  if (p2 === 78) return "Assam";
  if (p2 >= 80 && p2 <= 85) return "Bihar";
  return null;
}

export function calculateWeightBasedShippingPaise(params: {
  totalWeightGrams: number;
  baseChargePaise: number;
  baseWeightGrams: number;
  additionalWeightGrams: number;
  additionalChargePaise: number;
}): number {
  const baseWeight = Math.max(1, params.baseWeightGrams);
  const addWeight = Math.max(1, params.additionalWeightGrams);
  if (params.totalWeightGrams <= baseWeight) {
    return Math.max(0, params.baseChargePaise);
  }
  const extraGrams = params.totalWeightGrams - baseWeight;
  const extraSlabs = Math.ceil(extraGrams / addWeight);
  return Math.max(0, params.baseChargePaise) + extraSlabs * Math.max(0, params.additionalChargePaise);
}
