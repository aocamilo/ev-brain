import { SettleChargingSessionUseCase } from "./settle-charging-session.use-case";
import {
  FakeChargingSessionRepository,
  FakeClock,
  FakeSiteRepository,
  FakeUserRepository,
} from "../test-support/fakes";

const SITE_ID = "site-1";
const USER_ID = "user-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const userRepo = new FakeUserRepository();
  const sessionRepo = new FakeChargingSessionRepository();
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
  userRepo.seed({ id: USER_ID, siteId: SITE_ID, email: "user@test.local", name: "Test User", role: "resident", balanceCents: 50_000 });

  const useCase = new SettleChargingSessionUseCase(siteRepo, userRepo, sessionRepo, clock);
  return { useCase, siteRepo, userRepo, sessionRepo, clock };
}

describe("SettleChargingSessionUseCase", () => {
  it("settles an open session, closing it with the computed cost", async () => {
    const { useCase, sessionRepo } = makeSut();
    await sessionRepo.createOpen({
      siteId: SITE_ID,
      chargerRefId: "ref-1",
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000 });

    expect(sessionRepo.settledSessions).toEqual([
      {
        siteId: SITE_ID,
        chargerId: 2,
        endedAt: new Date("2026-01-01T10:00:00.000Z"),
        totalEnergyWh: 5_000,
        costCents: 4_500,
        endReason: "unknown",
      },
    ]);
  });

  it("uses the given endReason when provided", async () => {
    const { useCase, sessionRepo } = makeSut();
    await sessionRepo.createOpen({
      siteId: SITE_ID,
      chargerRefId: "ref-1",
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 1_000, endReason: "user_stopped" });

    expect(sessionRepo.settledSessions[0].endReason).toBe("user_stopped");
  });

  it("does nothing and does not throw when there is no open session (orphan or duplicate event)", async () => {
    const { useCase, sessionRepo } = makeSut();

    await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000 });

    expect(sessionRepo.settledSessions).toEqual([]);
  });

  it("settling the same event twice only charges once (idempotent)", async () => {
    const { useCase, sessionRepo, userRepo } = makeSut();
    await sessionRepo.createOpen({
      siteId: SITE_ID,
      chargerRefId: "ref-1",
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });

    await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000 });
    await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000 }); // reentrega QoS 1

    expect(sessionRepo.settledSessions).toHaveLength(1);
  });

  describe("con session_id de la central (firmware v2)", () => {
    async function openSession(sessionRepo: FakeChargingSessionRepository) {
      await sessionRepo.createOpen({
        siteId: SITE_ID,
        chargerRefId: "ref-1",
        chargerId: 2,
        userId: USER_ID,
        grantedCurrentMa: 16_000,
        grantedQuotaWh: 55_555,
      });
    }

    it("liquida y guarda el centralSessionId", async () => {
      const { useCase, sessionRepo } = makeSut();
      await openSession(sessionRepo);

      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000, centralSessionId: "111" });

      expect(sessionRepo.settledSessions).toHaveLength(1);
      expect(sessionRepo.settledSessions[0].centralSessionId).toBe("111");
    });

    it("un finished duplicado (reenvío tras reconexión) NO liquida la sesión nueva del mismo cargador", async () => {
      const { useCase, sessionRepo } = makeSut();
      await openSession(sessionRepo);
      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000, centralSessionId: "111" });

      await openSession(sessionRepo); // el residente inicia otra carga
      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000, centralSessionId: "111" });

      expect(sessionRepo.settledSessions).toHaveLength(1);
      expect(await sessionRepo.findOpenByKey(SITE_ID, 2)).not.toBeNull();
    });

    it("ignora un finished cuya session_id no coincide con la ligada por 'started'", async () => {
      const { useCase, sessionRepo } = makeSut();
      await openSession(sessionRepo);
      await useCase.recordStarted({ mqttSiteId: "test-site", chargerId: 2, centralSessionId: "222" });

      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 5_000, centralSessionId: "111" });
      expect(sessionRepo.settledSessions).toHaveLength(0);

      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 4_000, centralSessionId: "222" });
      expect(sessionRepo.settledSessions).toHaveLength(1);
    });

    it("'started' no pisa un centralSessionId ya ligado", async () => {
      const { useCase, sessionRepo } = makeSut();
      await openSession(sessionRepo);
      await useCase.recordStarted({ mqttSiteId: "test-site", chargerId: 2, centralSessionId: "222" });
      await useCase.recordStarted({ mqttSiteId: "test-site", chargerId: 2, centralSessionId: "333" });

      expect((await sessionRepo.findOpenByKey(SITE_ID, 2))?.centralSessionId).toBe("222");
    });

    it("session_id '0' se trata como ausente (comportamiento previo)", async () => {
      const { useCase, sessionRepo } = makeSut();
      await openSession(sessionRepo);

      await useCase.execute({ mqttSiteId: "test-site", chargerId: 2, totalEnergyWh: 0, centralSessionId: "0" });

      expect(sessionRepo.settledSessions).toHaveLength(1);
      expect(sessionRepo.settledSessions[0].centralSessionId).toBeUndefined();
    });
  });

  it("does nothing for an unknown mqttSiteId", async () => {
    const { useCase, sessionRepo } = makeSut();

    await useCase.execute({ mqttSiteId: "not-a-real-site", chargerId: 2, totalEnergyWh: 5_000 });

    expect(sessionRepo.settledSessions).toEqual([]);
  });
});
