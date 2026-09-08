import { CreateChargerUseCase } from "./create-charger.use-case";
import { FakeChargerRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

describe("CreateChargerUseCase", () => {
  it("creates a charger with no resident assigned", async () => {
    const chargerRepo = new FakeChargerRepository();
    const useCase = new CreateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, { chargerId: 4, maxCurrentMa: 16_000 });

    expect(result).toEqual({
      ok: true,
      charger: { id: expect.any(String), siteId: SITE_ID, chargerId: 4, userId: null, maxCurrentMa: 16_000, status: "enabled" },
    });
  });

  it("creates a charger assigned to a resident", async () => {
    const chargerRepo = new FakeChargerRepository();
    const useCase = new CreateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, { chargerId: 5, maxCurrentMa: 16_000, userId: "user-1" });

    expect(result).toEqual({ ok: true, charger: expect.objectContaining({ chargerId: 5, userId: "user-1" }) });
  });

  it("rejects a non-positive chargerId", async () => {
    const chargerRepo = new FakeChargerRepository();
    const useCase = new CreateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, { chargerId: 0, maxCurrentMa: 16_000 });

    expect(result).toEqual({ ok: false, reason: "invalid_charger_id" });
  });

  it("rejects a non-positive maxCurrentMa", async () => {
    const chargerRepo = new FakeChargerRepository();
    const useCase = new CreateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, { chargerId: 4, maxCurrentMa: 0 });

    expect(result).toEqual({ ok: false, reason: "invalid_max_current" });
  });

  it("returns already_exists for a chargerId already registered in the site", async () => {
    const chargerRepo = new FakeChargerRepository();
    chargerRepo.seed({ id: "c1", siteId: SITE_ID, chargerId: 4, userId: null, maxCurrentMa: 16_000, status: "enabled" });
    const useCase = new CreateChargerUseCase(chargerRepo);

    const result = await useCase.execute(SITE_ID, { chargerId: 4, maxCurrentMa: 16_000 });

    expect(result).toEqual({ ok: false, reason: "already_exists" });
  });
});
