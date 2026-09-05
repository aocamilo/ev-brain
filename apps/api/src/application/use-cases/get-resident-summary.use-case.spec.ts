import { GetResidentSummaryUseCase } from "./get-resident-summary.use-case";
import {
  FakeChargerRepository,
  FakeChargingSessionRepository,
  FakeClock,
  FakeSiteRepository,
  FakeTelemetryRepository,
  FakeUserRepository,
} from "../test-support/fakes";

const SITE_ID = "site-1";
const USER_ID = "user-1";
const CHARGER_REF_ID = "charger-ref-1";

function makeSut() {
  const userRepo = new FakeUserRepository();
  const siteRepo = new FakeSiteRepository();
  const chargerRepo = new FakeChargerRepository();
  const sessionRepo = new FakeChargingSessionRepository();
  const telemetryRepo = new FakeTelemetryRepository();
  const clock = new FakeClock(new Date("2026-01-01T12:00:00.000Z"));
  telemetryRepo.setClock(() => clock.now());
  sessionRepo.setClock(() => clock.now());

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
  userRepo.seed({
    id: USER_ID,
    siteId: SITE_ID,
    email: "residente@test.local",
    name: "Residente",
    role: "resident",
    balanceCents: 50_000,
  });

  const useCase = new GetResidentSummaryUseCase(userRepo, siteRepo, chargerRepo, sessionRepo, telemetryRepo);
  return { useCase, userRepo, siteRepo, chargerRepo, sessionRepo, telemetryRepo, clock };
}

describe("GetResidentSummaryUseCase", () => {
  it("returns null for an unknown user", async () => {
    const { useCase } = makeSut();

    expect(await useCase.execute("nobody")).toBeNull();
  });

  it("returns the summary with charger:null and no session when the user has no charger", async () => {
    const { useCase } = makeSut();

    const summary = await useCase.execute(USER_ID);

    expect(summary).toEqual({
      user: { id: USER_ID, email: "residente@test.local", name: "Residente", role: "resident", balanceCents: 50_000 },
      site: { pricePerKwhCents: 900, centralStatus: "online" },
      charger: null,
      activeSession: null,
      live: null,
    });
  });

  it("includes the charger and null session/live when the charger has no active session", async () => {
    const { useCase, chargerRepo } = makeSut();
    chargerRepo.seed({ id: CHARGER_REF_ID, siteId: SITE_ID, chargerId: 2, userId: USER_ID, maxCurrentMa: 16_000, status: "enabled" });

    const summary = await useCase.execute(USER_ID);

    expect(summary?.charger).toEqual({ chargerId: 2, status: "enabled", maxCurrentMa: 16_000 });
    expect(summary?.activeSession).toBeNull();
    expect(summary?.live).toBeNull();
  });

  it("includes the estimated energy/cost for an active session from telemetry since it started", async () => {
    const { useCase, chargerRepo, sessionRepo, telemetryRepo, clock } = makeSut();
    chargerRepo.seed({ id: CHARGER_REF_ID, siteId: SITE_ID, chargerId: 2, userId: USER_ID, maxCurrentMa: 16_000, status: "enabled" });
    await sessionRepo.createOpen({
      siteId: SITE_ID,
      chargerRefId: CHARGER_REF_ID,
      chargerId: 2,
      userId: USER_ID,
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
    });
    await telemetryRepo.recordBatch(SITE_ID, clock.now(), [{ chargerId: 2, currentMa: 16_000, energyWhDelta: 5_000 }]);

    const summary = await useCase.execute(USER_ID);

    expect(summary?.activeSession).toMatchObject({
      grantedCurrentMa: 16_000,
      grantedQuotaWh: 55_555,
      energyWhEstimated: 5_000,
      costCentsEstimated: 4_500, // floor(5000*900/1000)
    });
    expect(summary?.live).toEqual({ currentMa: 16_000, recordedAt: clock.now() });
  });

  it("does not treat telemetry older than the live window as live", async () => {
    const { useCase, chargerRepo, telemetryRepo, clock } = makeSut();
    chargerRepo.seed({ id: CHARGER_REF_ID, siteId: SITE_ID, chargerId: 2, userId: USER_ID, maxCurrentMa: 16_000, status: "enabled" });
    const oldTimestamp = new Date(clock.now().getTime() - 60_000); // 60s atrás
    await telemetryRepo.recordBatch(SITE_ID, oldTimestamp, [{ chargerId: 2, currentMa: 16_000, energyWhDelta: 20 }]);

    const summary = await useCase.execute(USER_ID);

    expect(summary?.live).toBeNull();
  });
});
