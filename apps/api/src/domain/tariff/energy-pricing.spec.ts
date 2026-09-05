import { quotaWhFor, costCentsFor } from "./energy-pricing";

describe("quotaWhFor", () => {
  it("converts balance into energy quota at the given tariff", () => {
    // 50000 centavos, 900 centavos/kWh -> 55555.5 Wh
    expect(quotaWhFor(50_000, 900)).toBe(55_555);
  });

  it("truncates instead of rounding when the division is not exact", () => {
    expect(quotaWhFor(100, 900)).toBe(111); // 111.11... -> nunca 112
  });

  it("returns zero quota for zero balance", () => {
    expect(quotaWhFor(0, 900)).toBe(0);
  });
});

describe("costCentsFor", () => {
  it("converts energy consumed into cost at the given tariff", () => {
    // 5000 Wh a 900 centavos/kWh = 4500 centavos
    expect(costCentsFor(5_000, 900)).toBe(4_500);
  });

  it("truncates instead of rounding when the division is not exact", () => {
    expect(costCentsFor(1, 900)).toBe(0); // 0.9 -> nunca 1
  });

  it("returns zero cost for zero energy", () => {
    expect(costCentsFor(0, 900)).toBe(0);
  });
});
