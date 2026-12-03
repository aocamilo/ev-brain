import { StartOtaDeploymentUseCase, OTA_URL_TTL_MS } from "./start-ota-deployment.use-case";
import {
  FakeCentralGateway,
  FakeChargerRepository,
  FakeClock,
  FakeFirmwareReleaseRepository,
  FakeFirmwareUrlSigner,
  FakeOtaDeploymentRepository,
  FakeSiteRepository,
} from "../test-support/fakes";

const SITE_ID = "site-1";
const NOW = new Date("2026-01-01T10:00:00.000Z");
const SHA = "ab".repeat(32);

function makeSut() {
  const siteRepo = new FakeSiteRepository();
  const chargerRepo = new FakeChargerRepository();
  const releaseRepo = new FakeFirmwareReleaseRepository();
  const deploymentRepo = new FakeOtaDeploymentRepository();
  const signer = new FakeFirmwareUrlSigner();
  const gateway = new FakeCentralGateway();
  const clock = new FakeClock(NOW);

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
  for (const chargerId of [1, 2]) {
    chargerRepo.seed({ id: `c${chargerId}`, siteId: SITE_ID, chargerId, userId: null, maxCurrentMa: 16_000, status: "enabled" });
  }
  const base = { sizeBytes: 123_456, sha256: SHA, storagePath: "x.bin", notes: null, chip: "esp32s3", createdAt: NOW };
  releaseRepo.seed({ id: "rel-central", target: "central", version: "2.0.1", ...base });
  releaseRepo.seed({ id: "rel-charger", target: "charger", version: "2.0.0", ...base });

  const useCase = new StartOtaDeploymentUseCase(siteRepo, chargerRepo, releaseRepo, deploymentRepo, signer, gateway, clock);
  return { useCase, deploymentRepo, gateway, signer };
}

const EXP = Math.floor((NOW.getTime() + OTA_URL_TTL_MS) / 1000);

describe("StartOtaDeploymentUseCase", () => {
  it("creates one central deployment and publishes the command without charger_id", async () => {
    const { useCase, deploymentRepo, gateway } = makeSut();

    const result = await useCase.execute(SITE_ID, { releaseId: "rel-central" });

    expect(result).toEqual({ ok: true, otaId: 1, deployments: [expect.objectContaining({ id: 1, otaId: 1, target: "central", chargerId: null, state: "pending" })] });
    expect(deploymentRepo.rows).toHaveLength(1);
    expect(gateway.otaCommands).toEqual([
      {
        mqttSiteId: "test-site",
        payload: {
          ota_id: 1,
          target: "central",
          version: "2.0.1",
          url: `http://api.test/firmware/releases/rel-central/binary?exp=${EXP}&sig=sig-rel-central-${EXP}`,
          sha256: SHA,
          size: 123_456,
        },
      },
    ]);
  });

  it("signs the download URL with a ~1 hour expiry", async () => {
    const { useCase, gateway, signer } = makeSut();

    await useCase.execute(SITE_ID, { releaseId: "rel-central" });

    const url = new URL(gateway.otaCommands[0].payload.url);
    const exp = Number(url.searchParams.get("exp"));
    expect(exp - NOW.getTime() / 1000).toBe(3600);
    expect(signer.verify("rel-central", exp, url.searchParams.get("sig")!, NOW)).toBe("ok");
  });

  it("targets a single registered charger", async () => {
    const { useCase, deploymentRepo, gateway } = makeSut();

    const result = await useCase.execute(SITE_ID, { releaseId: "rel-charger", chargerId: 2 });

    expect(result.ok).toBe(true);
    expect(deploymentRepo.rows.map((r) => r.chargerId)).toEqual([2]);
    expect(gateway.otaCommands[0].payload).toEqual(expect.objectContaining({ ota_id: 1, target: "charger", charger_id: 2, version: "2.0.0" }));
  });

  it("fans out to every registered charger with one row each, sharing the ota_id, and a single charger_id 0 command", async () => {
    const { useCase, deploymentRepo, gateway } = makeSut();

    const result = await useCase.execute(SITE_ID, { releaseId: "rel-charger" });

    expect(result).toEqual(expect.objectContaining({ ok: true, otaId: 1 }));
    expect(deploymentRepo.rows.map((r) => ({ otaId: r.otaId, chargerId: r.chargerId }))).toEqual([
      { otaId: 1, chargerId: 1 },
      { otaId: 1, chargerId: 2 },
    ]);
    expect(gateway.otaCommands).toHaveLength(1);
    expect(gateway.otaCommands[0].payload.charger_id).toBe(0);
  });

  it("treats chargerId 0 the same as all chargers", async () => {
    const { useCase, deploymentRepo } = makeSut();

    await useCase.execute(SITE_ID, { releaseId: "rel-charger", chargerId: 0 });

    expect(deploymentRepo.rows).toHaveLength(2);
  });

  it("rejects an unregistered charger without publishing", async () => {
    const { useCase, gateway, deploymentRepo } = makeSut();

    const result = await useCase.execute(SITE_ID, { releaseId: "rel-charger", chargerId: 9 });

    expect(result).toEqual({ ok: false, reason: "charger_not_found" });
    expect(gateway.otaCommands).toEqual([]);
    expect(deploymentRepo.rows).toEqual([]);
  });

  it("rejects a chargerId on a central release", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute(SITE_ID, { releaseId: "rel-central", chargerId: 1 });

    expect(result).toEqual({ ok: false, reason: "charger_id_not_allowed" });
  });

  it("rejects an unknown release", async () => {
    const { useCase } = makeSut();

    expect(await useCase.execute(SITE_ID, { releaseId: "nope" })).toEqual({ ok: false, reason: "release_not_found" });
  });

  it("rejects an unknown site", async () => {
    const { useCase } = makeSut();

    expect(await useCase.execute("other-site", { releaseId: "rel-central" })).toEqual({ ok: false, reason: "site_not_found" });
  });

  it("rejects a fan-out when the site has no registered chargers", async () => {
    const siteRepo = new FakeSiteRepository();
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
    const releaseRepo = new FakeFirmwareReleaseRepository();
    releaseRepo.seed({ id: "rel-charger", target: "charger", version: "2.0.0", sizeBytes: 1, sha256: SHA, storagePath: "x", notes: null, chip: "esp32s3", createdAt: NOW });
    const useCase = new StartOtaDeploymentUseCase(
      siteRepo,
      new FakeChargerRepository(),
      releaseRepo,
      new FakeOtaDeploymentRepository(),
      new FakeFirmwareUrlSigner(),
      new FakeCentralGateway(),
      new FakeClock(NOW),
    );

    expect(await useCase.execute(SITE_ID, { releaseId: "rel-charger" })).toEqual({ ok: false, reason: "no_chargers" });
  });
});
