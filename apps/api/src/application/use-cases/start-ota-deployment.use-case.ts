import { SiteRepository } from "../ports/site.repository";
import { ChargerRepository } from "../ports/charger.repository";
import { FirmwareReleaseRepository } from "../ports/firmware-release.repository";
import { OtaDeploymentRecord, OtaDeploymentRepository } from "../ports/ota-deployment.repository";
import { FirmwareUrlSignerPort } from "../ports/firmware-url-signer.port";
import { CentralGatewayPort, OtaCommandPayload } from "../ports/central-gateway.port";
import { ClockPort } from "../ports/clock.port";

/** Vigencia del link firmado: holgada para una descarga lenta por WiFi, corta para que un link filtrado caduque rápido. */
export const OTA_URL_TTL_MS = 60 * 60 * 1000;

export interface StartOtaDeploymentInput {
  releaseId: string;
  /** Solo para releases de cargador: ausente o 0 = todos los cargadores registrados del sitio. */
  chargerId?: number;
}

export type StartOtaDeploymentResult =
  | { ok: true; otaId: number; deployments: OtaDeploymentRecord[] }
  | {
      ok: false;
      reason: "site_not_found" | "release_not_found" | "charger_id_not_allowed" | "charger_not_found" | "no_chargers";
    };

/**
 * Una fila de OtaDeployment por dispositivo destino. Para "todos los
 * cargadores" se publica UN solo comando con charger_id 0 (la central
 * orquesta el orden y no rechaza los siguientes por "busy"); todas las
 * filas comparten el otaId y los reportes se resuelven por (ota_id,
 * charger_id) en RecordOtaStatusUseCase.
 */
export class StartOtaDeploymentUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
    private readonly releaseRepo: FirmwareReleaseRepository,
    private readonly deploymentRepo: OtaDeploymentRepository,
    private readonly urlSigner: FirmwareUrlSignerPort,
    private readonly gateway: CentralGatewayPort,
    private readonly clock: ClockPort,
  ) {}

  async execute(siteId: string, input: StartOtaDeploymentInput): Promise<StartOtaDeploymentResult> {
    const site = await this.siteRepo.findById(siteId);
    if (!site) return { ok: false, reason: "site_not_found" };

    const release = await this.releaseRepo.findById(input.releaseId);
    if (!release) return { ok: false, reason: "release_not_found" };

    const requestedChargerId = input.chargerId ?? 0;
    let chargerIds: Array<number | null>;
    let commandChargerId: number | undefined;

    if (release.target === "central") {
      if (requestedChargerId !== 0) return { ok: false, reason: "charger_id_not_allowed" };
      chargerIds = [null];
      commandChargerId = undefined;
    } else if (requestedChargerId !== 0) {
      const charger = await this.chargerRepo.findBySiteAndChargerId(siteId, requestedChargerId);
      if (!charger) return { ok: false, reason: "charger_not_found" };
      chargerIds = [requestedChargerId];
      commandChargerId = requestedChargerId;
    } else {
      const chargers = await this.chargerRepo.findAllBySite(siteId);
      if (chargers.length === 0) return { ok: false, reason: "no_chargers" };
      chargerIds = chargers.map((c) => c.chargerId);
      commandChargerId = 0;
    }

    const deployments = await this.deploymentRepo.createBatch({ siteId, releaseId: release.id, target: release.target, chargerIds });
    const otaId = deployments[0].otaId;

    const url = this.urlSigner.sign(release.id, new Date(this.clock.now().getTime() + OTA_URL_TTL_MS));
    const payload: OtaCommandPayload = {
      ota_id: otaId,
      target: release.target,
      ...(commandChargerId !== undefined ? { charger_id: commandChargerId } : {}),
      version: release.version,
      url,
      sha256: release.sha256,
      size: release.sizeBytes,
    };
    await this.gateway.publishOtaCommand(site.mqttSiteId, payload);

    return { ok: true, otaId, deployments };
  }
}
