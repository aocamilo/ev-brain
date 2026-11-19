import { Injectable } from "@nestjs/common";

/** Lo que reporta central/telemetry/detail por cargador (ver docs/20-protocolo-mqtt.md). */
export interface ChargerTelemetryDetail {
  chargerId: number;
  state: string | null;
  pilotV: number | null;
  gridV: number | null;
  currentA: number | null;
  powerW: number | null;
  pf: number | null;
  appliedCurrentA: number | null;
  energyTotalWh: number | null;
  sessionId: string | number | null;
  sessionEnergyWh: number | null;
  sessionSeconds: number | null;
  flags: Record<string, unknown>;
  mode: string | null;
  fwVersion: string | null;
  receivedAt: string;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Última lectura detallada por (sitio, cargador), SOLO en memoria: es
 * telemetría de diagnóstico de alta frecuencia (QoS 0) para el panel de
 * admin, no historia -- la historia de consumo sigue siendo
 * telemetry/batch -> TelemetrySample. Mismo espíritu que
 * MqttActivityLogService; se pierde al reiniciar la API, a propósito.
 */
@Injectable()
export class ChargerTelemetryDetailService {
  private readonly bySite = new Map<string, Map<number, ChargerTelemetryDetail>>();

  /** Devuelve false (y no guarda nada) si el payload no trae un charger_id entero. */
  record(mqttSiteId: string, data: Record<string, unknown>, receivedAt: Date = new Date()): boolean {
    const chargerId = data.charger_id;
    if (typeof chargerId !== "number" || !Number.isInteger(chargerId)) return false;

    const sessionId = data.session_id;
    const detail: ChargerTelemetryDetail = {
      chargerId,
      state: str(data.state),
      pilotV: num(data.pilot_v),
      gridV: num(data.grid_v),
      currentA: num(data.current_a),
      powerW: num(data.power_w),
      pf: num(data.pf),
      appliedCurrentA: num(data.applied_current_a),
      energyTotalWh: num(data.energy_total_wh),
      sessionId: typeof sessionId === "string" || typeof sessionId === "number" ? sessionId : null,
      sessionEnergyWh: num(data.session_energy_wh),
      sessionSeconds: num(data.session_seconds),
      flags: data.flags && typeof data.flags === "object" && !Array.isArray(data.flags) ? (data.flags as Record<string, unknown>) : {},
      mode: str(data.mode),
      fwVersion: str(data.fw_version),
      receivedAt: receivedAt.toISOString(),
    };

    const site = this.bySite.get(mqttSiteId) ?? new Map<number, ChargerTelemetryDetail>();
    site.set(chargerId, detail);
    this.bySite.set(mqttSiteId, site);
    return true;
  }

  getLatest(mqttSiteId: string): ChargerTelemetryDetail[] {
    return [...(this.bySite.get(mqttSiteId)?.values() ?? [])].sort((a, b) => a.chargerId - b.chargerId);
  }
}
