import { GetSiteDevicesUseCase } from "./get-site-devices.use-case";
import { FakeChargerRepository, FakeSiteRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

describe("GetSiteDevicesUseCase", () => {
  it("returns the central status/version and every registered charger with its inventory", async () => {
    const siteRepo = new FakeSiteRepository();
    const chargerRepo = new FakeChargerRepository();
    siteRepo.seed({
      id: SITE_ID,
      mqttSiteId: "test-site",
      maxSiteCurrentMa: 1,
      siteCapacityMa: 1,
      safetyFactor: 0.9,
      staticFallbackCurrentMa: 1,
      pricePerKwhCents: 1,
      centralStatus: "online",
      centralFwVersion: "2.0.0",
    });
    chargerRepo.seed({ id: "c1", siteId: SITE_ID, chargerId: 1, userId: null, maxCurrentMa: 16_000, status: "enabled" });
    await chargerRepo.updateInventory(SITE_ID, 1, { online: true, fwVersion: "1.9.0", lastState: "standby" });

    const result = await new GetSiteDevicesUseCase(siteRepo, chargerRepo).execute(SITE_ID);

    expect(result).toEqual({
      ok: true,
      devices: {
        central: { status: "online", fwVersion: "2.0.0", lastSeenAt: null },
        chargers: [expect.objectContaining({ chargerId: 1, online: true, fwVersion: "1.9.0", lastState: "standby" })],
      },
    });
  });

  it("rejects an unknown site", async () => {
    const result = await new GetSiteDevicesUseCase(new FakeSiteRepository(), new FakeChargerRepository()).execute("nope");

    expect(result).toEqual({ ok: false, reason: "site_not_found" });
  });
});
