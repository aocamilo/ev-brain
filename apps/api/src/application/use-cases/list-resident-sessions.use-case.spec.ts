import { ListResidentSessionsUseCase } from "./list-resident-sessions.use-case";
import { FakeChargingSessionRepository, FakeClock } from "../test-support/fakes";

const SITE_ID = "site-1";
const CHARGER_REF_ID = "charger-ref-1";
const USER_ID = "user-1";

describe("ListResidentSessionsUseCase", () => {
  it("returns closed sessions for the user, paginated", async () => {
    const sessionRepo = new FakeChargingSessionRepository();
    const clock = new FakeClock(new Date("2026-01-01T10:00:00.000Z"));
    sessionRepo.setClock(() => clock.now());
    const useCase = new ListResidentSessionsUseCase(sessionRepo);

    await sessionRepo.createOpen({ siteId: SITE_ID, chargerRefId: CHARGER_REF_ID, chargerId: 2, userId: USER_ID, grantedCurrentMa: 16_000, grantedQuotaWh: 10_000 });
    await sessionRepo.settleAndClose({ siteId: SITE_ID, chargerId: 2, endedAt: clock.now(), totalEnergyWh: 1_000, costCents: 900, endReason: "user_stopped" });

    const result = await useCase.execute(USER_ID, 20, 0);

    expect(result.total).toBe(1);
    expect(result.items).toEqual([
      { id: expect.any(String), startedAt: clock.now(), endedAt: clock.now(), totalEnergyWh: 1_000, costCents: 900, endReason: "user_stopped" },
    ]);
  });

  it("returns an empty list for a user with no sessions yet", async () => {
    const sessionRepo = new FakeChargingSessionRepository();
    const useCase = new ListResidentSessionsUseCase(sessionRepo);

    const result = await useCase.execute("someone-new", 20, 0);

    expect(result).toEqual({ items: [], total: 0 });
  });
});
