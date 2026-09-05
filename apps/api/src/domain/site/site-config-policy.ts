export interface SiteConfigCandidate {
  maxSiteCurrentMa: number;
  siteCapacityMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
}

export type SiteConfigValidation =
  | { ok: true }
  | { ok: false; reason: "invalid_safety_factor" | "max_current_exceeds_capacity" | "fallback_exceeds_max_current" | "invalid_price" };

/**
 * Seguridad eléctrica, no solo validación de formulario: un valor mal puesto
 * llega directo a budget.available_ma() en la central real (ver
 * firmware/central/core/budget.py).
 */
export function validateSiteConfig(candidate: SiteConfigCandidate): SiteConfigValidation {
  if (candidate.safetyFactor <= 0 || candidate.safetyFactor > 1) {
    return { ok: false, reason: "invalid_safety_factor" };
  }
  if (candidate.maxSiteCurrentMa > candidate.siteCapacityMa) {
    return { ok: false, reason: "max_current_exceeds_capacity" };
  }
  if (candidate.staticFallbackCurrentMa > candidate.maxSiteCurrentMa) {
    return { ok: false, reason: "fallback_exceeds_max_current" };
  }
  if (candidate.pricePerKwhCents <= 0) {
    return { ok: false, reason: "invalid_price" };
  }
  return { ok: true };
}
