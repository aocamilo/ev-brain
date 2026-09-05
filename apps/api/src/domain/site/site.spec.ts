import { toCentralConfig } from "./site";

describe("toCentralConfig", () => {
  it("maps site fields to the exact keys main.py::_on_config expects", () => {
    const config = toCentralConfig({
      maxSiteCurrentMa: 120_000,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 60_000,
      pricePerKwhCents: 900,
    });

    expect(config).toEqual({
      max_site_current_ma: 120_000,
      safety_factor: 0.9,
      static_fallback_current_ma: 60_000,
      tariff_per_kwh: 900,
    });
  });

  it("keeps safety_factor as a number, never a string", () => {
    const config = toCentralConfig({
      maxSiteCurrentMa: 120_000,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 60_000,
      pricePerKwhCents: 900,
    });

    expect(typeof config.safety_factor).toBe("number");
  });
});
