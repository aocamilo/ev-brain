import { RecordCentralStatusUseCase } from "./record-central-status.use-case";
import { FakeCentralGateway, FakeClock, FakeSiteRepository } from "../test-support/fakes";
import { PublishSiteConfigUseCase } from "./publish-site-config.use-case";

const SITE_ID = "site-1";

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const gateway = new FakeCentralGateway();
  const clock = new FakeClock(new Date("2026-01-01T10:00:00.000Z"));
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
  const publishConfig = new PublishSiteConfigUseCase(siteRepo, gateway);
  const useCase = new RecordCentralStatusUseCase(siteRepo, publishConfig, clock);
  return { useCase, siteRepo, gateway, clock };
}

describe("RecordCentralStatusUseCase", () => {
  it("records the status and timestamp for a known site", async () => {
    const { useCase, siteRepo, clock } = makeSut();

    await useCase.execute("test-site", "online");

    expect(siteRepo.statusUpdates).toEqual([
      { siteId: SITE_ID, status: "online", lastSeenAt: clock.now() },
    ]);
  });

  it("re-publishes the retained config when the central comes online", async () => {
    const { useCase, gateway } = makeSut();

    await useCase.execute("test-site", "online");

    expect(gateway.siteConfigs).toHaveLength(1);
    expect(gateway.siteConfigs[0].mqttSiteId).toBe("test-site");
  });

  it("does not re-publish config when the status is offline", async () => {
    const { useCase, gateway } = makeSut();

    await useCase.execute("test-site", "offline");

    expect(gateway.siteConfigs).toEqual([]);
  });

  it("does nothing for an unknown mqttSiteId", async () => {
    const { useCase, siteRepo } = makeSut();

    await useCase.execute("not-a-real-site", "online");

    expect(siteRepo.statusUpdates).toEqual([]);
  });

  it("stores the firmware version when the status carries one", async () => {
    const { useCase, siteRepo } = makeSut();

    await useCase.execute("test-site", "online", "2.0.0");

    expect(siteRepo.fwVersionUpdates).toEqual([{ siteId: SITE_ID, fwVersion: "2.0.0" }]);
  });

  it("does not touch the firmware version when the status has none (e.g. LWT offline)", async () => {
    const { useCase, siteRepo } = makeSut();

    await useCase.execute("test-site", "offline");

    expect(siteRepo.fwVersionUpdates).toEqual([]);
  });
});
