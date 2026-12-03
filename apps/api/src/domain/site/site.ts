export interface SiteConfigFields {
  maxSiteCurrentMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
  /** Capacidad física por línea de la acometida (mA). */
  siteCapacityMa: number;
}

export interface CentralConfig {
  max_site_current_ma: number;
  safety_factor: number;
  static_fallback_current_ma: number;
  tariff_per_kwh: number;
  // Lo usa el maestro Arduino con medidor de acometida (PZEM): presupuesto EV
  // = min(max_site × factor, site_capacity × factor − consumo medido por línea).
  // La central MicroPython lo ignora.
  site_capacity_ma: number;
}

/**
 * Las claves son exactamente las que lee main.py::_on_config en el
 * dispositivo real — no son un capricho de nombres, son el contrato.
 */
export function toCentralConfig(site: SiteConfigFields): CentralConfig {
  return {
    max_site_current_ma: site.maxSiteCurrentMa,
    safety_factor: site.safetyFactor,
    static_fallback_current_ma: site.staticFallbackCurrentMa,
    tariff_per_kwh: site.pricePerKwhCents,
    site_capacity_ma: site.siteCapacityMa,
  };
}
