import { PublishSiteConfigUseCase } from "./publish-site-config.use-case";
import { FakeCentralGateway, FakeSiteRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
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
  const useCase = new PublishSiteConfigUseCase(siteRepo, gateway);
  return { useCase, siteRepo, gateway };
}

describe("PublishSiteConfigUseCase", () => {
  it("publishes the config for a single site", async () => {
    const { useCase, gateway } = makeSut();

    await useCase.execute(SITE_ID);

    expect(gateway.siteConfigs).toEqual([
      {
        mqttSiteId: "test-site",
        payload: {
          max_site_current_ma: 120_000,
          safety_factor: 0.9,
          static_fallback_current_ma: 60_000,
          tariff_per_kwh: 900,
          site_capacity_ma: 140_000,
        },
      },
    ]);
  });

  it("publishes the config for every known site", async () => {
    const { useCase, siteRepo, gateway } = makeSut();
    siteRepo.seed({
      id: "site-2",
      mqttSiteId: "sim-site",
      maxSiteCurrentMa: 50_000,
      siteCapacityMa: 60_000,
      safetyFactor: 1,
      staticFallbackCurrentMa: 20_000,
      pricePerKwhCents: 800,
      centralStatus: "online",
    });

    await useCase.executeAll();

    expect(gateway.siteConfigs.map((c) => c.mqttSiteId).sort()).toEqual(["sim-site", "test-site"]);
  });

  it("does nothing for an unknown siteId", async () => {
    const { useCase, gateway } = makeSut();

    await useCase.execute("not-a-real-id");

    expect(gateway.siteConfigs).toEqual([]);
  });
});
