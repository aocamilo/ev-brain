import { RecordCentralInventoryUseCase } from "./record-central-inventory.use-case";
import { FakeChargerRepository, FakeClock, FakeOtaDeploymentRepository, FakeSiteRepository } from "../test-support/fakes";

const SITE_ID = "site-1";
const NOW = new Date("2026-01-01T10:00:00.000Z");

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const chargerRepo = new FakeChargerRepository();
  const clock = new FakeClock(NOW);
  siteRepo.seed({
    id: SITE_ID,
    mqttSiteId: "test-site",
    maxSiteCurrentMa: 1,
    siteCapacityMa: 1,
    safetyFactor: 0.9,
    staticFallbackCurrentMa: 1,
    pricePerKwhCents: 1,
    centralStatus: "online",
  });
  for (const chargerId of [1, 2]) {
    chargerRepo.seed({ id: `c${chargerId}`, siteId: SITE_ID, chargerId, userId: null, maxCurrentMa: 16_000, status: "enabled" });
  }
  const deploymentRepo = new FakeOtaDeploymentRepository();
  deploymentRepo.releaseVersions.set("rel-211", "2.1.1");
  const useCase = new RecordCentralInventoryUseCase(siteRepo, chargerRepo, clock, deploymentRepo);
  return { useCase, siteRepo, chargerRepo, deploymentRepo };
}

describe("RecordCentralInventoryUseCase", () => {
  it("stores the central firmware version", async () => {
    const { useCase, siteRepo } = makeSut();

    await useCase.execute("test-site", { centralFwVersion: "2.0.0", chargers: [] });

    expect(siteRepo.fwVersionUpdates).toEqual([{ siteId: SITE_ID, fwVersion: "2.0.0" }]);
  });

  it("updates version, state, mode and lastSeenAt of a registered online charger", async () => {
    const { useCase, chargerRepo } = makeSut();

    await useCase.execute("test-site", {
      centralFwVersion: "2.0.0",
      chargers: [{ chargerId: 1, online: true, fwVersion: "1.9.0", state: "charging", mode: "slave", ip: "192.168.1.20" }],
    });

    const [charger1] = await chargerRepo.findDevicesBySite(SITE_ID);
    expect(charger1).toEqual(
      expect.objectContaining({ chargerId: 1, online: true, fwVersion: "1.9.0", lastState: "charging", mode: "slave", lastSeenAt: NOW }),
    );
  });

  it("marks a registered charger missing from the inventory as offline", async () => {
    const { useCase, chargerRepo } = makeSut();
    await chargerRepo.updateInventory(SITE_ID, 2, { online: true, fwVersion: "1.0.0" });

    await useCase.execute("test-site", { chargers: [{ chargerId: 1, online: true }] });

    const devices = await chargerRepo.findDevicesBySite(SITE_ID);
    expect(devices[1]).toEqual(expect.objectContaining({ chargerId: 2, online: false, fwVersion: "1.0.0" }));
  });

  it("keeps the previous lastSeenAt when a charger is reported offline", async () => {
    const { useCase, chargerRepo } = makeSut();
    const earlier = new Date("2025-12-31T00:00:00.000Z");
    await chargerRepo.updateInventory(SITE_ID, 1, { online: true, lastSeenAt: earlier });

    await useCase.execute("test-site", { chargers: [{ chargerId: 1, online: false, state: "fault" }] });

    const [charger1] = await chargerRepo.findDevicesBySite(SITE_ID);
    expect(charger1).toEqual(expect.objectContaining({ online: false, lastState: "fault", lastSeenAt: earlier }));
  });

  it("ignores chargers the central reports but nobody registered", async () => {
    const { useCase, chargerRepo } = makeSut();

    await useCase.execute("test-site", { chargers: [{ chargerId: 42, online: true, fwVersion: "2.0.0" }] });

    expect(chargerRepo.inventory.has(`${SITE_ID}:42`)).toBe(false);
    expect(await chargerRepo.findDevicesBySite(SITE_ID)).toHaveLength(2);
  });

  it("does nothing for an unknown site", async () => {
    const { useCase, siteRepo, chargerRepo } = makeSut();

    await useCase.execute("nope", { centralFwVersion: "2.0.0", chargers: [{ chargerId: 1, online: true }] });

    expect(siteRepo.fwVersionUpdates).toEqual([]);
    expect(chargerRepo.inventory.size).toBe(0);
  });

  // El "success" del cargador es un único datagrama justo antes de reiniciar:
  // si se pierde, el despliegue quedaría "downloading" para siempre aunque el
  // equipo ya corra la versión nueva. El inventario lo reconcilia.
  it("completes an open charger deployment when the inventory shows the target version running", async () => {
    const { useCase, deploymentRepo } = makeSut();
    const [d1, d2] = await deploymentRepo.createBatch({ siteId: SITE_ID, releaseId: "rel-211", target: "charger", chargerIds: [1, 2] });
    await deploymentRepo.updateState(d1.id, { state: "downloading", progressPct: 90, errorCode: 0, reportedVersion: "2.1.0" });

    await useCase.execute("test-site", {
      chargers: [
        { chargerId: 1, online: true, fwVersion: "2.1.1" },
        { chargerId: 2, online: true, fwVersion: "2.1.0" },
      ],
    });

    const rows = await deploymentRepo.findByOtaId(d1.otaId);
    expect(rows.find((r) => r.id === d1.id)).toEqual(expect.objectContaining({ state: "success", progressPct: 100, reportedVersion: "2.1.1" }));
    expect(rows.find((r) => r.id === d2.id)?.state).toBe("pending");
  });

  it("completes an open central deployment when the central reports the target version", async () => {
    const { useCase, deploymentRepo } = makeSut();
    const [d] = await deploymentRepo.createBatch({ siteId: SITE_ID, releaseId: "rel-211", target: "central", chargerIds: [null] });

    await useCase.execute("test-site", { centralFwVersion: "2.1.1", chargers: [] });

    expect((await deploymentRepo.findByOtaId(d.otaId))[0]).toEqual(expect.objectContaining({ state: "success", reportedVersion: "2.1.1" }));
  });

  it("never rewrites a terminal deployment (a rollback stays failed)", async () => {
    const { useCase, deploymentRepo } = makeSut();
    const [d] = await deploymentRepo.createBatch({ siteId: SITE_ID, releaseId: "rel-211", target: "charger", chargerIds: [1] });
    await deploymentRepo.updateState(d.id, { state: "failed", progressPct: 100, errorCode: -7, reportedVersion: "2.1.0" });

    await useCase.execute("test-site", { chargers: [{ chargerId: 1, online: true, fwVersion: "2.1.1" }] });

    expect((await deploymentRepo.findByOtaId(d.otaId))[0].state).toBe("failed");
  });
});
