import { StopChargeUseCase } from "./stop-charge.use-case";
import { FakeCentralGateway, FakeChargerRepository, FakeSiteRepository } from "../test-support/fakes";

const SITE_ID = "site-1";
const USER_ID = "user-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const chargerRepo = new FakeChargerRepository();
  const gateway = new FakeCentralGateway();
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
  chargerRepo.seed({
    id: "charger-ref-1",
    siteId: SITE_ID,
    chargerId: 2,
    userId: USER_ID,
    maxCurrentMa: 16_000,
    status: "enabled",
  });
  const useCase = new StopChargeUseCase(siteRepo, chargerRepo, gateway);
  return { useCase, gateway };
}

describe("StopChargeUseCase", () => {
  it("publishes a stop command for the user's charger via REST", async () => {
    const { useCase, gateway } = makeSut();

    const result = await useCase.executeForUser(USER_ID, "user_requested");

    expect(result).toEqual({ ok: true });
    expect(gateway.stopCommands).toEqual([
      { mqttSiteId: "test-site", payload: { charger_id: 2, reason: "user_requested" } },
    ]);
  });

  it("returns not found and does not publish when the user has no charger", async () => {
    const { useCase, gateway } = makeSut();

    const result = await useCase.executeForUser("someone-with-no-charger", "user_requested");

    expect(result).toEqual({ ok: false, reason: "no_charger_assigned" });
    expect(gateway.stopCommands).toEqual([]);
  });

  it("publishes a stop command for a charger by site+chargerId, for admin use", async () => {
    const { useCase, gateway } = makeSut();

    const result = await useCase.executeForSiteAndCharger(SITE_ID, 2, "admin_stopped");

    expect(result).toEqual({ ok: true });
    expect(gateway.stopCommands).toEqual([
      { mqttSiteId: "test-site", payload: { charger_id: 2, reason: "admin_stopped" } },
    ]);
  });

  it("returns not found and does not publish for an unknown site+chargerId", async () => {
    const { useCase, gateway } = makeSut();

    const result = await useCase.executeForSiteAndCharger(SITE_ID, 99, "admin_stopped");

    expect(result).toEqual({ ok: false, reason: "no_charger_assigned" });
    expect(gateway.stopCommands).toEqual([]);
  });
});
