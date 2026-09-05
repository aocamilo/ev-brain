import { decide } from "./authorization-policy";
import { I_MIN_MA, U16_MAX, MAX_QUOTA_WH } from "../shared/protocol-limits";

function input(overrides: Partial<Parameters<typeof decide>[0]> = {}) {
  return {
    chargerStatus: "enabled",
    chargerMaxCurrentMa: 16_000,
    balanceCents: 50_000,
    pricePerKwhCents: 900,
    ...overrides,
  };
}

describe("decide", () => {
  it("authorizes when the charger is enabled and the balance is enough", () => {
    const decision = decide(input());

    expect(decision).toEqual({
      authorized: true,
      maxCurrentMa: 16_000,
      quotaWh: 55_555,
    });
  });

  it("denies with charger_disabled when the charger is not enabled", () => {
    const decision = decide(input({ chargerStatus: "disabled" }));

    expect(decision).toEqual({ authorized: false, reason: "charger_disabled" });
  });

  it("denies with insufficient_balance when the resulting quota is below the minimum", () => {
    const decision = decide(input({ balanceCents: 1 }));

    expect(decision).toEqual({ authorized: false, reason: "insufficient_balance" });
  });

  it("clamps maxCurrentMa to the protocol's u16 range", () => {
    const decision = decide(input({ chargerMaxCurrentMa: 100_000 }));

    expect(decision).toEqual({
      authorized: true,
      maxCurrentMa: U16_MAX,
      quotaWh: 55_555,
    });
  });

  it("never grants less than I_MIN_MA even if the charger's cap is lower", () => {
    const decision = decide(input({ chargerMaxCurrentMa: 1_000 }));

    expect(decision).toEqual({
      authorized: true,
      maxCurrentMa: I_MIN_MA,
      quotaWh: 55_555,
    });
  });

  it("clamps quotaWh to the business maximum even with a huge balance", () => {
    const decision = decide(input({ balanceCents: 100_000_000 }));

    expect(decision).toEqual({
      authorized: true,
      maxCurrentMa: 16_000,
      quotaWh: MAX_QUOTA_WH,
    });
  });
});
