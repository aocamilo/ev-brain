import { AuthorizeChargeUseCase } from "./authorize-charge.use-case";
import {
  FakeCentralGateway,
  FakeChargerRepository,
  FakeChargingSessionRepository,
  FakeClock,
  FakeSiteRepository,
  FakeUserRepository,
} from "../test-support/fakes";

const SITE_ID = "site-1";
const USER_ID = "user-1";
const CHARGER_REF_ID = "charger-ref-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const chargerRepo = new FakeChargerRepository();
  const userRepo = new FakeUserRepository();
  const sessionRepo = new FakeChargingSessionRepository();
  const gateway = new FakeCentralGateway();
  const clock = new FakeClock();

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
  chargerRepo.seed({
    id: CHARGER_REF_ID,
    siteId: SITE_ID,
    chargerId: 2,
    userId: USER_ID,
    maxCurrentMa: 16_000,
    status: "enabled",
  });

  const useCase = new AuthorizeChargeUseCase(siteRepo, chargerRepo, userRepo, sessionRepo, gateway, clock);
  return { useCase, siteRepo, chargerRepo, userRepo, sessionRepo, gateway, clock };
}

describe("AuthorizeChargeUseCase", () => {
  it("authorizes via the MQTT path and publishes the exact contract payload", async () => {
    const { useCase, gateway } = makeSut();

    const decision = await useCase.execute({ source: "mqtt", mqttSiteId: "test-site", chargerId: 2 });

    expect(decision).toEqual({ authorized: true, maxCurrentMa: 16_000, quotaWh: 55_555 });
    expect(gateway.authResponses).toEqual([
      {
        mqttSiteId: "test-site",
        payload: { charger_id: 2, authorized: true, max_current_ma: 16_000, quota_wh: 55_555 },
      },
    ]);
  });

  it("authorizes via the REST path, resolving the charger from the user", async () => {
    const { useCase, gateway } = makeSut();

    const decision = await useCase.execute({ source: "rest", userId: USER_ID });

    expect(decision).toEqual({ authorized: true, maxCurrentMa: 16_000, quotaWh: 55_555 });
    expect(gateway.authResponses[0].payload.charger_id).toBe(2);
  });

  it("denies with a reason and publishes it when there is not enough balance", async () => {
    const { useCase, userRepo, gateway } = makeSut();
    userRepo.seed({ id: USER_ID, siteId: SITE_ID, email: "user@test.local", name: "Test User", role: "resident", balanceCents: 1 });

    const decision = await useCase.execute({ source: "mqtt", mqttSiteId: "test-site", chargerId: 2 });

    expect(decision).toEqual({ authorized: false, reason: "insufficient_balance" });
    expect(gateway.authResponses).toEqual([
      { mqttSiteId: "test-site", payload: { charger_id: 2, authorized: false, reason: "insufficient_balance" } },
    ]);
  });

  it("does not authorize twice while a session is already open, and does not publish again", async () => {
    const { useCase, gateway } = makeSut();
    await useCase.execute({ source: "mqtt", mqttSiteId: "test-site", chargerId: 2 });
    gateway.authResponses = [];

    const decision = await useCase.execute({ source: "mqtt", mqttSiteId: "test-site", chargerId: 2 });

    expect(decision).toEqual({ authorized: false, reason: "already_charging" });
    expect(gateway.authResponses).toEqual([
      { mqttSiteId: "test-site", payload: { charger_id: 2, authorized: false, reason: "already_charging" } },
    ]);
  });

  it("does not throw and does not publish for an unknown mqttSiteId", async () => {
    const { useCase, gateway } = makeSut();

    const decision = await useCase.execute({ source: "mqtt", mqttSiteId: "not-a-real-site", chargerId: 2 });

    expect(decision).toEqual({ authorized: false, reason: "unknown_site" });
    expect(gateway.authResponses).toEqual([]);
  });

  it("does not throw for a charger_id that never joined the central", async () => {
    const { useCase, gateway } = makeSut();

    const decision = await useCase.execute({ source: "mqtt", mqttSiteId: "test-site", chargerId: 999 });

    expect(decision).toEqual({ authorized: false, reason: "charger_not_registered" });
    expect(gateway.authResponses).toEqual([
      { mqttSiteId: "test-site", payload: { charger_id: 999, authorized: false, reason: "charger_not_registered" } },
    ]);
  });

  it("denies with no_charger_assigned via REST when the user has no charger", async () => {
    const { useCase, gateway } = makeSut();

    const decision = await useCase.execute({ source: "rest", userId: "someone-with-no-charger" });

    expect(decision).toEqual({ authorized: false, reason: "no_charger_assigned" });
    expect(gateway.authResponses).toEqual([]);
  });
});
