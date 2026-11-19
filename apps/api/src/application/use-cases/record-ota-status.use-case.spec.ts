import { RecordOtaStatusUseCase } from "./record-ota-status.use-case";
import { FakeOtaDeploymentRepository, FakeSiteRepository } from "../test-support/fakes";

const SITE_ID = "site-1";

async function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const deploymentRepo = new FakeOtaDeploymentRepository();
  const site = {
    maxSiteCurrentMa: 1,
    siteCapacityMa: 1,
    safetyFactor: 0.9,
    staticFallbackCurrentMa: 1,
    pricePerKwhCents: 1,
    centralStatus: "online",
  };
  siteRepo.seed({ id: SITE_ID, mqttSiteId: "test-site", ...site });
  siteRepo.seed({ id: "site-2", mqttSiteId: "other-site", ...site });

  // otaId 1 = central; otaId 2 = fan-out a cargadores 1 y 2 (filas 2 y 3).
  await deploymentRepo.createBatch({ siteId: SITE_ID, releaseId: "rel-central", target: "central", chargerIds: [null] });
  await deploymentRepo.createBatch({ siteId: SITE_ID, releaseId: "rel-charger", target: "charger", chargerIds: [1, 2] });

  const useCase = new RecordOtaStatusUseCase(siteRepo, deploymentRepo);
  return { useCase, deploymentRepo };
}

describe("RecordOtaStatusUseCase", () => {
  it("records progress for the central deployment", async () => {
    const { useCase, deploymentRepo } = await makeSut();

    const result = await useCase.execute("test-site", { otaId: 1, chargerId: null, state: "downloading", progressPct: 40, errorCode: 0, version: "2.0.0" });

    expect(result).toEqual({ ok: true, updated: 1 });
    expect(deploymentRepo.rows[0]).toEqual(expect.objectContaining({ state: "downloading", progressPct: 40, errorCode: 0, reportedVersion: "2.0.0" }));
  });

  it("maps a fan-out report to the row of that charger only", async () => {
    const { useCase, deploymentRepo } = await makeSut();

    await useCase.execute("test-site", { otaId: 2, chargerId: 2, state: "success", progressPct: 100, version: "2.0.1" });

    const [, charger1, charger2] = deploymentRepo.rows;
    expect(charger1.state).toBe("pending");
    expect(charger2).toEqual(expect.objectContaining({ state: "success", progressPct: 100, reportedVersion: "2.0.1" }));
  });

  it("applies a report without charger_id to every row of the ota_id (e.g. rejected_busy for the whole batch)", async () => {
    const { useCase, deploymentRepo } = await makeSut();

    const result = await useCase.execute("test-site", { otaId: 2, state: "rejected_busy", errorCode: 7 });

    expect(result).toEqual({ ok: true, updated: 2 });
    expect(deploymentRepo.rows.slice(1).map((r) => [r.state, r.errorCode])).toEqual([
      ["rejected_busy", 7],
      ["rejected_busy", 7],
    ]);
  });

  it("is idempotent when the same report is redelivered", async () => {
    const { useCase, deploymentRepo } = await makeSut();
    const report = { otaId: 1, state: "failed", progressPct: 60, errorCode: 3, version: "2.0.0" };

    await useCase.execute("test-site", report);
    const snapshot = { ...deploymentRepo.rows[0], updatedAt: undefined };
    await useCase.execute("test-site", report);

    expect({ ...deploymentRepo.rows[0], updatedAt: undefined }).toEqual(snapshot);
  });

  it("does not let a stale downloading report revive a finished deployment", async () => {
    const { useCase, deploymentRepo } = await makeSut();
    await useCase.execute("test-site", { otaId: 1, state: "success", version: "2.0.1" });

    const result = await useCase.execute("test-site", { otaId: 1, state: "downloading", progressPct: 80 });

    expect(result).toEqual({ ok: true, updated: 0 });
    expect(deploymentRepo.rows[0]).toEqual(expect.objectContaining({ state: "success", progressPct: 100 }));
  });

  it("ignores an unknown ota_id", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute("test-site", { otaId: 999, state: "success" })).toEqual({ ok: false, reason: "unknown_ota" });
  });

  it("ignores a report from another site's central", async () => {
    const { useCase, deploymentRepo } = await makeSut();

    const result = await useCase.execute("other-site", { otaId: 1, state: "success" });

    expect(result).toEqual({ ok: false, reason: "unknown_ota" });
    expect(deploymentRepo.rows[0].state).toBe("pending");
  });

  it("ignores a charger_id that is not part of the deployment", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute("test-site", { otaId: 2, chargerId: 5, state: "success" })).toEqual({ ok: false, reason: "unknown_ota" });
  });

  it("rejects a state the central is not allowed to report", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute("test-site", { otaId: 1, state: "pending" })).toEqual({ ok: false, reason: "invalid_state" });
  });
});
