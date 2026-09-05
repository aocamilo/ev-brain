import { validateSiteConfig } from "./site-config-policy";

const VALID: Parameters<typeof validateSiteConfig>[0] = {
  maxSiteCurrentMa: 120_000,
  siteCapacityMa: 140_000,
  safetyFactor: 0.9,
  staticFallbackCurrentMa: 60_000,
  pricePerKwhCents: 900,
};

describe("validateSiteConfig", () => {
  it("accepts a well-formed config", () => {
    expect(validateSiteConfig(VALID)).toEqual({ ok: true });
  });

  it("rejects safetyFactor of 0", () => {
    expect(validateSiteConfig({ ...VALID, safetyFactor: 0 })).toEqual({ ok: false, reason: "invalid_safety_factor" });
  });

  it("rejects safetyFactor above 1", () => {
    expect(validateSiteConfig({ ...VALID, safetyFactor: 1.1 })).toEqual({ ok: false, reason: "invalid_safety_factor" });
  });

  it("accepts safetyFactor of exactly 1", () => {
    expect(validateSiteConfig({ ...VALID, safetyFactor: 1 })).toEqual({ ok: true });
  });

  it("rejects maxSiteCurrentMa above siteCapacityMa", () => {
    expect(validateSiteConfig({ ...VALID, maxSiteCurrentMa: 150_000 })).toEqual({
      ok: false,
      reason: "max_current_exceeds_capacity",
    });
  });

  it("rejects staticFallbackCurrentMa above maxSiteCurrentMa", () => {
    expect(validateSiteConfig({ ...VALID, staticFallbackCurrentMa: 130_000 })).toEqual({
      ok: false,
      reason: "fallback_exceeds_max_current",
    });
  });

  it("rejects a non-positive pricePerKwhCents", () => {
    expect(validateSiteConfig({ ...VALID, pricePerKwhCents: 0 })).toEqual({ ok: false, reason: "invalid_price" });
  });
});
