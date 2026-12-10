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
