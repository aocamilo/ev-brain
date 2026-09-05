import { SitePrismaRepository } from "../../src/infrastructure/persistence/repositories/site.prisma-repository";
import { ChargerPrismaRepository } from "../../src/infrastructure/persistence/repositories/charger.prisma-repository";
import { PrismaService } from "../../src/infrastructure/persistence/prisma.service";
import { testPrisma, truncateAll } from "../support/db";

const SITE_ID = "44444444-4444-4444-4444-444444444444";
const USER_ID = "55555555-5555-5555-5555-555555555555";
const CHARGER_REF_ID = "66666666-6666-6666-6666-666666666666";

describe("Site/Charger PrismaRepositories (Postgres real)", () => {
  const siteRepo = new SitePrismaRepository(testPrisma as unknown as PrismaService);
  const chargerRepo = new ChargerPrismaRepository(testPrisma as unknown as PrismaService);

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
    await testPrisma.user.create({
      data: { id: USER_ID, siteId: SITE_ID, email: "int-test@example.com", name: "Integration Test", balanceCents: 50_000 },
    });
    await testPrisma.charger.create({
      data: { id: CHARGER_REF_ID, siteId: SITE_ID, chargerId: 2, userId: USER_ID, maxCurrentMa: 16_000, status: "enabled" },
    });
  });

  afterAll(async () => {
    await truncateAll();
    await testPrisma.$disconnect();
  });

  describe("SitePrismaRepository.updateConfig", () => {
    it("persists the patched fields and leaves siteCapacityMa untouched", async () => {
      const updated = await siteRepo.updateConfig(SITE_ID, {
        maxSiteCurrentMa: 100_000,
        safetyFactor: 0.8,
        staticFallbackCurrentMa: 50_000,
        pricePerKwhCents: 950,
      });

      expect(updated).toMatchObject({ maxSiteCurrentMa: 100_000, safetyFactor: 0.8, staticFallbackCurrentMa: 50_000, pricePerKwhCents: 950 });
      expect(updated?.siteCapacityMa).toBe(140_000);
    });

    it("returns null for an unknown site instead of throwing", async () => {
      const updated = await siteRepo.updateConfig("00000000-0000-0000-0000-000000000000", {
        maxSiteCurrentMa: 100_000,
        safetyFactor: 0.8,
        staticFallbackCurrentMa: 50_000,
        pricePerKwhCents: 950,
      });

      expect(updated).toBeNull();
    });
  });

  describe("ChargerPrismaRepository", () => {
    it("findAllBySite lists every charger for the site, ordered by chargerId", async () => {
      await testPrisma.charger.create({
        data: { siteId: SITE_ID, chargerId: 1, maxCurrentMa: 16_000, status: "enabled" },
      });

      const chargers = await chargerRepo.findAllBySite(SITE_ID);

      expect(chargers.map((c) => c.chargerId)).toEqual([1, 2]);
    });

    it("update persists a status change and returns the updated record", async () => {
      const updated = await chargerRepo.update(SITE_ID, 2, { status: "disabled" });

      expect(updated?.status).toBe("disabled");
      const row = await testPrisma.charger.findUnique({ where: { id: CHARGER_REF_ID } });
      expect(row?.status).toBe("disabled");
    });

    it("update returns null for an unknown charger instead of throwing", async () => {
      const updated = await chargerRepo.update(SITE_ID, 999, { status: "disabled" });

      expect(updated).toBeNull();
    });
  });
});
