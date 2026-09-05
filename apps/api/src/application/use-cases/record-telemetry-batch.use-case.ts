import { SiteRepository } from "../ports/site.repository";
import { TelemetryReading, TelemetryRepository } from "../ports/telemetry.repository";
import { ClockPort } from "../ports/clock.port";

/**
 * telemetry/batch sobrescribe por charger_id dentro de cada ventana de 5s
 * en la central (no acumula, ver _handle_telemetry en
 * firmware/central/app/orchestrator.py), así que NO es fuente autoritativa
 * para facturar — eso se hace con total_energy_wh de sessions/events (el
 * contador propio del cargador). Esto solo persiste para históricos/UI en
 * vivo.
 */
export class RecordTelemetryBatchUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly telemetryRepo: TelemetryRepository,
    private readonly clock: ClockPort,
  ) {}

  async execute(mqttSiteId: string, readings: TelemetryReading[]): Promise<void> {
    if (readings.length === 0) return;

    const site = await this.siteRepo.findByMqttSiteId(mqttSiteId);
    if (!site) return;

    await this.telemetryRepo.recordBatch(site.id, this.clock.now(), readings);
  }
}
