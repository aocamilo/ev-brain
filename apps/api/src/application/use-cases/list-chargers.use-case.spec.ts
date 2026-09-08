import { ListChargersUseCase } from "./list-chargers.use-case";
import { FakeChargerRepository, FakeChargingSessionRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

describe("ListChargersUseCase", () => {
  it("attaches accumulated consumption to each charger, defaulting to zero", async () => {
    const chargerRepo = new FakeChargerRepository();
    chargerRepo.seed({ id: "c1", siteId: SITE_ID, chargerId: 2, userId: "user-1", maxCurrentMa: 16_000, status: "enabled" });
    chargerRepo.seed({ id: "c2", siteId: SITE_ID, chargerId: 3, userId: null, maxCurrentMa: 16_000, status: "enabled" });
    const sessionRepo = new FakeChargingSessionRepository();
    sessionRepo.settledSessions.push({ siteId: SITE_ID, chargerId: 2, endedAt: new Date(), totalEnergyWh: 5_000, costCents: 450, endReason: "user_stopped" });
    sessionRepo.settledSessions.push({ siteId: SITE_ID, chargerId: 2, endedAt: new Date(), totalEnergyWh: 1_200, costCents: 108, endReason: "user_stopped" });
    const useCase = new ListChargersUseCase(chargerRepo, sessionRepo);

    const result = await useCase.execute(SITE_ID);

    expect(result).toEqual([
      { id: "c1", siteId: SITE_ID, chargerId: 2, userId: "user-1", maxCurrentMa: 16_000, status: "enabled", totalEnergyWh: 6_200 },
      { id: "c2", siteId: SITE_ID, chargerId: 3, userId: null, maxCurrentMa: 16_000, status: "enabled", totalEnergyWh: 0 },
    ]);
  });
});
