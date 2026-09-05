import { RecordTelemetryBatchUseCase } from "./record-telemetry-batch.use-case";
import { FakeClock, FakeSiteRepository, FakeTelemetryRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const telemetryRepo = new FakeTelemetryRepository();
  const clock = new FakeClock(new Date("2026-01-01T10:00:00.000Z"));
  siteRepo.seed({
    id: SITE_ID,
    mqttSiteId: "test-site",
    maxSiteCurrentMa: 120_000,
    siteCapacityMa: 140_000,
    safetyFactor: 0.9,
    staticFallbackCurrentMa: 60_000,
    pricePerKwhCents: 900,
    centralStatus: "online",
  });
  const useCase = new RecordTelemetryBatchUseCase(siteRepo, telemetryRepo, clock);
  return { useCase, siteRepo, telemetryRepo, clock };
}

describe("RecordTelemetryBatchUseCase", () => {
  it("records every reading in the batch for a known site", async () => {
    const { useCase, telemetryRepo, clock } = makeSut();

    await useCase.execute("test-site", [
      { chargerId: 2, currentMa: 16_000, energyWhDelta: 22 },
      { chargerId: 3, currentMa: 8_000, energyWhDelta: 10 },
    ]);

    expect(telemetryRepo.recorded).toEqual([
      {
        siteId: SITE_ID,
        recordedAt: clock.now(),
        readings: [
          { chargerId: 2, currentMa: 16_000, energyWhDelta: 22 },
          { chargerId: 3, currentMa: 8_000, energyWhDelta: 10 },
        ],
      },
    ]);
  });

  it("does nothing for an empty batch", async () => {
    const { useCase, telemetryRepo } = makeSut();

    await useCase.execute("test-site", []);

    expect(telemetryRepo.recorded).toEqual([]);
  });

  it("does nothing for an unknown mqttSiteId", async () => {
    const { useCase, telemetryRepo } = makeSut();

    await useCase.execute("not-a-real-site", [{ chargerId: 2, currentMa: 1_000, energyWhDelta: 1 }]);

    expect(telemetryRepo.recorded).toEqual([]);
  });
});
