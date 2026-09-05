import { settle } from "./charging-session";

describe("settle", () => {
  it("charges the full cost when the balance covers it", () => {
    const result = settle({ totalEnergyWh: 5_000, pricePerKwhCents: 900, availableBalanceCents: 50_000 });

    expect(result).toEqual({ costCents: 4_500, unbilledCents: 0 });
  });

  it("clamps the cost to the available balance when energy overshoots the granted quota", () => {
    // el último delta de telemetría puede pasarse de la cuota otorgada; el
    // saldo nunca debe quedar negativo por eso.
    const result = settle({ totalEnergyWh: 100_000, pricePerKwhCents: 900, availableBalanceCents: 50_000 });

    expect(result).toEqual({ costCents: 50_000, unbilledCents: 40_000 });
  });

  it("charges zero for zero energy consumed", () => {
    const result = settle({ totalEnergyWh: 0, pricePerKwhCents: 900, availableBalanceCents: 50_000 });

    expect(result).toEqual({ costCents: 0, unbilledCents: 0 });
  });

  it("never produces a negative unbilledCents when the balance covers the cost exactly", () => {
    const result = settle({ totalEnergyWh: 5_000, pricePerKwhCents: 900, availableBalanceCents: 4_500 });

    expect(result).toEqual({ costCents: 4_500, unbilledCents: 0 });
  });
});
