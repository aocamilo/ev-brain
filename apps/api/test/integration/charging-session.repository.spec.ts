import { ChargingSessionPrismaRepository } from "../../src/infrastructure/persistence/repositories/charging-session.prisma-repository";
import { PrismaService } from "../../src/infrastructure/persistence/prisma.service";
import { testPrisma, truncateAll } from "../support/db";

const SITE_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const CHARGER_REF_ID = "33333333-3333-3333-3333-333333333333";

describe("ChargingSessionPrismaRepository (Postgres real)", () => {
  const repo = new ChargingSessionPrismaRepository(testPrisma as unknown as PrismaService);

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
      data: {
        id: CHARGER_REF_ID,
        siteId: SITE_ID,
        chargerId: 2,
        userId: USER_ID,
        maxCurrentMa: 16_000,
        status: "enabled",
      },
    });
  });

  afterAll(async () => {
    await truncateAll();
    await testPrisma.$disconnect();
  });

  it("creates an open session and persists the exact granted values", async () => {
    const result = await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    expect(result.ok).toBe(true);
    const row = await testPrisma.chargingSession.findUnique({
      where: { openKey: `${SITE_ID}:2` },
    });
    expect(row).not.toBeNull();
    expect(row?.grantedCurrentMa).toBe(16_000);
  });

  it("rejects a second open session for the same charger at the database level", async () => {
    await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    const second = await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 8_000,
      grantedQuotaWh: 10_000,
    });

    expect(second).toEqual({ ok: false, reason: "already_open" });
    const count = await testPrisma.chargingSession.count({ where: { chargerId: 2, siteId: SITE_ID } });
    expect(count).toBe(1); // no se creó una segunda fila
  });

  it("settles atomically: closes the session, debits the user, and creates a wallet transaction", async () => {
    await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    const result = await repo.settleAndClose({
      siteId: SITE_ID,
      chargerId: 2,
      endedAt: new Date("2026-01-01T12:00:00.000Z"),
      totalEnergyWh: 5_000,
      costCents: 4_500,
      endReason: "user_stopped",
    });

    expect(result.ok).toBe(true);

    const session = await testPrisma.chargingSession.findFirst({ where: { chargerId: 2, siteId: SITE_ID } });
    expect(session?.openKey).toBeNull();
    expect(session?.costCents).toBe(4_500);
    expect(session?.endReason).toBe("user_stopped");

    const user = await testPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user?.balanceCents).toBe(45_500);

    const wallet = await testPrisma.walletTransaction.findMany({ where: { userId: USER_ID } });
    expect(wallet).toHaveLength(1);
    expect(wallet[0].amountCents).toBe(-4_500);
  });

  it("allows a new session to open again once the previous one is settled", async () => {
    await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });
    await repo.settleAndClose({
      siteId: SITE_ID,
      chargerId: 2,
      endedAt: new Date(),
      totalEnergyWh: 1_000,
      costCents: 900,
      endReason: "user_stopped",
    });

    const reopened = await repo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 40_000,
    });

    expect(reopened.ok).toBe(true);
  });

  it("returns no_open_session and changes nothing when settling a charger with no open session", async () => {
    const result = await repo.settleAndClose({
      siteId: SITE_ID,
      chargerId: 2,
      endedAt: new Date(),
      totalEnergyWh: 5_000,
      costCents: 4_500,
      endReason: "unknown",
    });

    expect(result).toEqual({ ok: false, reason: "no_open_session" });
    const user = await testPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user?.balanceCents).toBe(50_000); // sin cambios
  });

  it("listByUser paginates closed sessions newest-first and reports the total", async () => {
    for (let i = 0; i < 3; i++) {
      await repo.createOpen({
        siteId: SITE_ID,
        chargerRefId: CHARGER_REF_ID,
        chargerId: 2,
        userId: USER_ID,
        grantedCurrentMa: 16_000,
        grantedQuotaWh: 10_000,
      });
      await repo.settleAndClose({
        siteId: SITE_ID,
        chargerId: 2,
        endedAt: new Date(),
        totalEnergyWh: 1_000 * (i + 1),
        costCents: 900,
        endReason: "user_stopped",
      });
    }

    const page = await repo.listByUser(USER_ID, 2, 0);

    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(2);
    expect(page.items[0].totalEnergyWh).toBe(3_000); // la más reciente primero
  });
});
