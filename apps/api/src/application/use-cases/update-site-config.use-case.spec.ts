import { UpdateSiteConfigUseCase } from "./update-site-config.use-case";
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
  const publishSiteConfig = new PublishSiteConfigUseCase(siteRepo, gateway);
  const useCase = new UpdateSiteConfigUseCase(siteRepo, publishSiteConfig);
  return { useCase, siteRepo, gateway };
}

describe("UpdateSiteConfigUseCase", () => {
  it("persists a valid patch and republishes the retained config over MQTT", async () => {
    const { useCase, siteRepo, gateway } = makeSut();

    const result = await useCase.execute(SITE_ID, {
      maxSiteCurrentMa: 100_000,
      safetyFactor: 0.8,
      staticFallbackCurrentMa: 50_000,
      pricePerKwhCents: 950,
    });

    expect(result).toEqual({ ok: true });
    expect((await siteRepo.findById(SITE_ID))?.maxSiteCurrentMa).toBe(100_000);
    expect(gateway.siteConfigs).toEqual([
      {
        mqttSiteId: "test-site",
        payload: {
          max_site_current_ma: 100_000,
          safety_factor: 0.8,
          static_fallback_current_ma: 50_000,
          tariff_per_kwh: 950,
          site_capacity_ma: 140_000,
        },
      },
    ]);
  });

  it("rejects an invalid patch without persisting or publishing anything", async () => {
    const { useCase, siteRepo, gateway } = makeSut();

    const result = await useCase.execute(SITE_ID, {
      maxSiteCurrentMa: 999_999,
      safetyFactor: 0.8,
      staticFallbackCurrentMa: 50_000,
      pricePerKwhCents: 950,
    });

    expect(result).toEqual({ ok: false, reason: "max_current_exceeds_capacity" });
    expect((await siteRepo.findById(SITE_ID))?.maxSiteCurrentMa).toBe(120_000);
    expect(gateway.siteConfigs).toEqual([]);
  });

  it("returns not_found for an unknown site", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute("nobody", {
      maxSiteCurrentMa: 100_000,
      safetyFactor: 0.8,
      staticFallbackCurrentMa: 50_000,
      pricePerKwhCents: 950,
    });

    expect(result).toEqual({ ok: false, reason: "not_found" });
  });
});
