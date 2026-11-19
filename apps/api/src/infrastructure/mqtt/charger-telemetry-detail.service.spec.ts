import { ChargerTelemetryDetailService } from "./charger-telemetry-detail.service";

const PAYLOAD = {
  charger_id: 2,
  state: "charging",
  pilot_v: 6.1,
  grid_v: 228.4,
  current_a: 15.9,
  power_w: 3620,
  pf: 0.99,
  applied_current_a: 16,
  energy_total_wh: 120_000,
  session_id: 17,
  session_energy_wh: 1500,
  session_seconds: 900,
  flags: { relay: true },
  mode: "slave",
  fw_version: "2.0.0",
};

describe("ChargerTelemetryDetailService", () => {
  it("keeps the latest reading per charger, mapped to camelCase", () => {
    const service = new ChargerTelemetryDetailService();
    const at = new Date("2026-01-01T10:00:00.000Z");

    service.record("s1", PAYLOAD, at);

    expect(service.getLatest("s1")).toEqual([
      {
        chargerId: 2,
        state: "charging",
        pilotV: 6.1,
        gridV: 228.4,
        currentA: 15.9,
        powerW: 3620,
        pf: 0.99,
        appliedCurrentA: 16,
        energyTotalWh: 120_000,
        sessionId: 17,
        sessionEnergyWh: 1500,
        sessionSeconds: 900,
        flags: { relay: true },
        mode: "slave",
        fwVersion: "2.0.0",
        receivedAt: at.toISOString(),
      },
    ]);
  });

  it("overwrites the previous reading of the same charger and sorts by charger id", () => {
    const service = new ChargerTelemetryDetailService();

    service.record("s1", { ...PAYLOAD, charger_id: 3 });
    service.record("s1", PAYLOAD);
    service.record("s1", { ...PAYLOAD, current_a: 8 });

    expect(service.getLatest("s1").map((d) => [d.chargerId, d.currentA])).toEqual([
      [2, 8],
      [3, 15.9],
    ]);
  });

  it("isolates sites", () => {
    const service = new ChargerTelemetryDetailService();

    service.record("s1", PAYLOAD);

    expect(service.getLatest("s2")).toEqual([]);
  });

  it("ignores a payload without an integer charger_id and nulls out non-numeric fields", () => {
    const service = new ChargerTelemetryDetailService();

    expect(service.record("s1", { ...PAYLOAD, charger_id: "2" })).toBe(false);
    service.record("s1", { charger_id: 1, current_a: "x", flags: [1] });

    expect(service.getLatest("s1")).toEqual([expect.objectContaining({ chargerId: 1, currentA: null, flags: {}, state: null })]);
  });
});
