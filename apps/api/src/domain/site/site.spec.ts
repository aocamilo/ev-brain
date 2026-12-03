import { toCentralConfig } from "./site";

describe("toCentralConfig", () => {
  it("maps site fields to the exact keys main.py::_on_config expects", () => {
    const config = toCentralConfig({
      maxSiteCurrentMa: 120_000,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 60_000,
      pricePerKwhCents: 900,
      siteCapacityMa: 140_000,
    });

    expect(config).toEqual({
      max_site_current_ma: 120_000,
      safety_factor: 0.9,
      static_fallback_current_ma: 60_000,
      tariff_per_kwh: 900,
      // Capacidad por línea de la acometida: el maestro con medidor (PZEM)
      // limita el presupuesto EV a esto × safety_factor − consumo medido.
      site_capacity_ma: 140_000,
    });
  });

  it("keeps safety_factor as a number, never a string", () => {
    const config = toCentralConfig({
      maxSiteCurrentMa: 120_000,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 60_000,
      pricePerKwhCents: 900,
      siteCapacityMa: 140_000,
    });

    expect(typeof config.safety_factor).toBe("number");
  });
});
