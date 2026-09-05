import { UpdateChargerUseCase } from "./update-charger.use-case";
import { FakeChargerRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

describe("UpdateChargerUseCase", () => {
  it("persists the patch and returns the updated charger", async () => {
    const chargerRepo = new FakeChargerRepository();
    chargerRepo.seed({ id: "c1", siteId: SITE_ID, chargerId: 2, userId: "user-1", maxCurrentMa: 16_000, status: "enabled" });
    const useCase = new UpdateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, 2, { status: "disabled" });

    expect(result).toEqual({ ok: true, charger: { id: "c1", siteId: SITE_ID, chargerId: 2, userId: "user-1", maxCurrentMa: 16_000, status: "disabled" } });
  });

  it("returns not_found for an unknown charger", async () => {
    const chargerRepo = new FakeChargerRepository();
    const useCase = new UpdateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, 99, { status: "disabled" });

    expect(result).toEqual({ ok: false, reason: "not_found" });
  });
});
