import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { MqttConnectionService } from "./mqtt-connection.service";
import { extractSiteId, matchTopic, topicPattern } from "./topics";
import { decodeTelemetryBatch, TelemetryBatchDecodeError } from "./codecs/telemetry-batch.codec";
import { AuthorizeChargeUseCase } from "../../application/use-cases/authorize-charge.use-case";
import { SettleChargingSessionUseCase } from "../../application/use-cases/settle-charging-session.use-case";
import { RecordTelemetryBatchUseCase } from "../../application/use-cases/record-telemetry-batch.use-case";
import { RecordCentralStatusUseCase } from "../../application/use-cases/record-central-status.use-case";
import { RecordOtaStatusUseCase } from "../../application/use-cases/record-ota-status.use-case";
import {
  InventoryCharger,
  RecordCentralInventoryUseCase,
} from "../../application/use-cases/record-central-inventory.use-case";
import { ChargerTelemetryDetailService } from "./charger-telemetry-detail.service";
import { GridTelemetryService } from "./grid-telemetry.service";

/**
 * Despacha cada mensaje entrante al caso de uso que corresponde. Un
 * try/catch por mensaje es obligatorio acá: el callback 'message' de mqtt.js
 * es síncrono, y una promesa rechazada sin capturar es un unhandledRejection
 * que en Node con --unhandled-rejections=throw (default) mata el proceso.
 * Mismo espíritu que el try/except OSError de adapters/espnow_downlink.py
 * en el firmware.
 */
@Injectable()
export class MqttRouterService implements OnModuleInit {
  private readonly logger = new Logger(MqttRouterService.name);

  constructor(
    private readonly connection: MqttConnectionService,
    private readonly recordCentralStatus: RecordCentralStatusUseCase,
    private readonly settleSession: SettleChargingSessionUseCase,
    private readonly recordTelemetry: RecordTelemetryBatchUseCase,
    private readonly authorizeCharge: AuthorizeChargeUseCase,
    private readonly recordOtaStatus: RecordOtaStatusUseCase,
    private readonly recordInventory: RecordCentralInventoryUseCase,
    private readonly telemetryDetail: ChargerTelemetryDetailService,
    private readonly gridTelemetry: GridTelemetryService,
  ) {}

  onModuleInit() {
    this.connection.onMessage((topic, payload) => {
      this.dispatch(topic, payload).catch((err) =>
        this.logger.error(`fallo procesando ${topic}: ${err instanceof Error ? err.message : err}`),
      );
    });

    this.connection.subscribe("sites/+/central/status", 1);
    this.connection.subscribe("sites/+/central/sessions/events", 1);
    this.connection.subscribe("sites/+/central/telemetry/batch", 0);
    this.connection.subscribe("sites/+/central/substation", 1);
    this.connection.subscribe("sites/+/central/alarms", 1);
    this.connection.subscribe("sites/+/server/auth/request", 1);
    this.connection.subscribe(topicPattern("central_ota_status"), 1);
    // Retained: al (re)conectar la API recibe el último inventario de cada central.
    this.connection.subscribe(topicPattern("central_inventory"), 1);
    this.connection.subscribe(topicPattern("central_telemetry_detail"), 0);
    this.connection.subscribe(topicPattern("central_grid"), 0);
    // central/config queda deliberadamente FUERA: es retained y lo publica
    // esta misma API -- suscribirse con # se auto-alimentaría en cada
    // reconexión.
  }

  private async dispatch(topic: string, payload: Buffer): Promise<void> {
    const mqttSiteId = extractSiteId(topic);
    if (!mqttSiteId) return;

    if (matchTopic("sites/+/central/status", topic)) {
      const data = JSON.parse(payload.toString());
      await this.recordCentralStatus.execute(mqttSiteId, data.state, typeof data.fw_version === "string" ? data.fw_version : null);
      return;
    }

    if (matchTopic("sites/+/central/sessions/events", topic)) {
      const data = JSON.parse(payload.toString());
      // Solo "finished" liquida. "plugged"/"unplugged"/"started" (y cualquier
      // evento futuro) son informativos: se registran y se ignoran sin error.
      const centralSessionId =
        typeof data.session_id === "number" || typeof data.session_id === "string" ? String(data.session_id) : undefined;
      if (data.event === "started" && centralSessionId) {
        await this.settleSession.recordStarted({ mqttSiteId, chargerId: data.charger_id, centralSessionId });
        return;
      }
      if (data.event !== "finished") {
        this.logger.debug(`${topic}: evento "${data.event}" del cargador ${data.charger_id} ignorado`);
        return;
      }
      await this.settleSession.execute({
        mqttSiteId,
        chargerId: data.charger_id,
        totalEnergyWh: data.total_energy_wh,
        endReason: data.reason,
        centralSessionId,
      });
      return;
    }

    if (matchTopic("sites/+/central/telemetry/batch", topic)) {
      try {
        const readings = decodeTelemetryBatch(payload);
        await this.recordTelemetry.execute(mqttSiteId, readings);
      } catch (err) {
        if (err instanceof TelemetryBatchDecodeError) {
          this.logger.warn(`lote de telemetría descartado (${topic}): ${err.message}`);
          return;
        }
        throw err;
      }
      return;
    }

    if (matchTopic("sites/+/server/auth/request", topic)) {
      const data = JSON.parse(payload.toString());
      await this.authorizeCharge.execute({ source: "mqtt", mqttSiteId, chargerId: data.charger_id });
      return;
    }

    if (matchTopic(topicPattern("central_ota_status"), topic)) {
      const data = JSON.parse(payload.toString());
      const result = await this.recordOtaStatus.execute(mqttSiteId, {
        otaId: data.ota_id,
        chargerId: typeof data.charger_id === "number" ? data.charger_id : null,
        state: data.state,
        progressPct: data.progress_pct,
        errorCode: data.error_code,
        version: typeof data.version === "string" ? data.version : null,
      });
      if (!result.ok) this.logger.warn(`${topic}: reporte OTA descartado (${result.reason}) ota_id=${data.ota_id}`);
      return;
    }

    if (matchTopic(topicPattern("central_inventory"), topic)) {
      const data = JSON.parse(payload.toString());
      const chargers: InventoryCharger[] = Array.isArray(data.chargers)
        ? data.chargers
            .filter((c: { charger_id?: unknown }) => typeof c?.charger_id === "number")
            .map((c: Record<string, unknown>) => ({
              chargerId: c.charger_id as number,
              online: c.online === true,
              fwVersion: typeof c.fw_version === "string" ? c.fw_version : undefined,
              state: typeof c.state === "string" ? c.state : undefined,
              mode: typeof c.mode === "string" ? c.mode : undefined,
              ip: typeof c.ip === "string" ? c.ip : undefined,
            }))
        : [];
      await this.recordInventory.execute(mqttSiteId, {
        centralFwVersion: typeof data.central_fw_version === "string" ? data.central_fw_version : null,
        chargers,
      });
      return;
    }

    if (matchTopic(topicPattern("central_telemetry_detail"), topic)) {
      const data = JSON.parse(payload.toString());
      if (!this.telemetryDetail.record(mqttSiteId, data)) {
        this.logger.warn(`${topic}: telemetría detallada sin charger_id válido, descartada`);
      }
      return;
    }

    if (matchTopic(topicPattern("central_grid"), topic)) {
      const data = JSON.parse(payload.toString());
      if (data && typeof data === "object" && !Array.isArray(data)) this.gridTelemetry.record(mqttSiteId, data);
      return;
    }

    if (matchTopic("sites/+/central/substation", topic) || matchTopic("sites/+/central/alarms", topic)) {
      // Fuera de alcance de este recorte: se reenvían solo a logs por ahora.
      this.logger.log(`${topic}: ${payload.toString()}`);
    }
  }
}
