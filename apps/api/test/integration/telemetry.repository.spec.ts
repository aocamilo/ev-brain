import { TelemetryPrismaRepository } from "../../src/infrastructure/persistence/repositories/telemetry.prisma-repository";
import { PrismaService } from "../../src/infrastructure/persistence/prisma.service";
import { testPrisma, truncateAll } from "../support/db";

const SITE_ID = "77777777-7777-7777-7777-777777777777";

describe("TelemetryPrismaRepository (Postgres real)", () => {
  const repo = new TelemetryPrismaRepository(testPrisma as unknown as PrismaService);

  beforeEach(async () => {
    await truncateAll();
    await testPrisma.site.create({
      data: {
        id: SITE_ID,
        mqttSiteId: "integration-test-site",
        name: "Sitio de integración",
        maxSiteCurrentMa: 120_000,
        siteCapacityMa: 140_000,
        safetyFactor: 0.9,
        staticFallbackCurrentMa: 60_000,
        pricePerKwhCents: 900,
      },
    });
  });

  afterAll(async () => {
    await truncateAll();
    await testPrisma.$disconnect();
  });

  it("findLatestForCharger discards telemetry older than the requested window", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 60_000);
    await repo.recordBatch(SITE_ID, old, [{ chargerId: 2, currentMa: 5_000, energyWhDelta: 10 }]);

    expect(await repo.findLatestForCharger(SITE_ID, 2, 30_000)).toBeNull();

    await repo.recordBatch(SITE_ID, now, [{ chargerId: 2, currentMa: 8_000, energyWhDelta: 20 }]);

    const latest = await repo.findLatestForCharger(SITE_ID, 2, 30_000);
    expect(latest?.currentMa).toBe(8_000);
  });

  it("sumEnergySince adds only readings recorded at or after the given timestamp", async () => {
    const cutoff = new Date("2026-01-01T12:00:00.000Z");
    await repo.recordBatch(SITE_ID, new Date(cutoff.getTime() - 1_000), [{ chargerId: 2, currentMa: 1_000, energyWhDelta: 999 }]);
    await repo.recordBatch(SITE_ID, cutoff, [{ chargerId: 2, currentMa: 1_000, energyWhDelta: 100 }]);
    await repo.recordBatch(SITE_ID, new Date(cutoff.getTime() + 1_000), [{ chargerId: 2, currentMa: 1_000, energyWhDelta: 50 }]);

    expect(await repo.sumEnergySince(SITE_ID, 2, cutoff)).toBe(150);
  });
});
