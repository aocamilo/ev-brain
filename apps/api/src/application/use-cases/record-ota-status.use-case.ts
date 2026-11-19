import { isReportableOtaState, normalizeProgressPct, shouldApplyOtaReport } from "../../domain/firmware/firmware-release";
import { SiteRepository } from "../ports/site.repository";
import { OtaDeploymentRepository } from "../ports/ota-deployment.repository";

export interface OtaStatusReport {
  otaId: number;
  /** null/0/ausente = el reporte aplica a todas las filas de ese ota_id (central, o un rechazo del lote completo). */
  chargerId?: number | null;
  state: string;
  progressPct?: number;
  errorCode?: number;
  version?: string | null;
}

export type RecordOtaStatusResult =
  | { ok: true; updated: number }
  | { ok: false; reason: "unknown_site" | "unknown_ota" | "invalid_state" };

/**
 * Idempotente frente a reentregas QoS 1: reaplicar el mismo reporte deja
 * la fila igual, y un "downloading" viejo nunca pisa un estado terminal.
 * Un ota_id desconocido (o de otro sitio) se ignora sin error.
 */
export class RecordOtaStatusUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly deploymentRepo: OtaDeploymentRepository,
  ) {}

  async execute(mqttSiteId: string, report: OtaStatusReport): Promise<RecordOtaStatusResult> {
    if (!isReportableOtaState(report.state)) return { ok: false, reason: "invalid_state" };
    const state = report.state;

    const site = await this.siteRepo.findByMqttSiteId(mqttSiteId);
    if (!site) return { ok: false, reason: "unknown_site" };

    // Una central solo puede reportar sobre despliegues de su propio sitio.
    const rows = (await this.deploymentRepo.findByOtaId(report.otaId)).filter((r) => r.siteId === site.id);
    if (rows.length === 0) return { ok: false, reason: "unknown_ota" };

    const chargerId = report.chargerId ?? 0;
    const targets = chargerId > 0 ? rows.filter((r) => r.chargerId === chargerId) : rows;
    if (targets.length === 0) return { ok: false, reason: "unknown_ota" };

    let updated = 0;
    for (const row of targets) {
      if (!shouldApplyOtaReport(row.state, state)) continue;
      await this.deploymentRepo.updateState(row.id, {
        state,
        progressPct: normalizeProgressPct(state, report.progressPct),
        errorCode: Number.isInteger(report.errorCode) ? (report.errorCode as number) : 0,
        reportedVersion: typeof report.version === "string" ? report.version : row.reportedVersion,
      });
      updated++;
    }
    return { ok: true, updated };
  }
}
