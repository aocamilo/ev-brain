import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { MqttConnectionService } from "./mqtt-connection.service";
import { extractSiteId, matchTopic } from "./topics";
import { decodeTelemetryBatch, TelemetryBatchDecodeError } from "./codecs/telemetry-batch.codec";
import { AuthorizeChargeUseCase } from "../../application/use-cases/authorize-charge.use-case";
import { SettleChargingSessionUseCase } from "../../application/use-cases/settle-charging-session.use-case";
import { RecordTelemetryBatchUseCase } from "../../application/use-cases/record-telemetry-batch.use-case";
import { RecordCentralStatusUseCase } from "../../application/use-cases/record-central-status.use-case";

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
    // central/config queda deliberadamente FUERA: es retained y lo publica
    // esta misma API -- suscribirse con # se auto-alimentaría en cada
    // reconexión.
  }

  private async dispatch(topic: string, payload: Buffer): Promise<void> {
    const mqttSiteId = extractSiteId(topic);
    if (!mqttSiteId) return;

    if (matchTopic("sites/+/central/status", topic)) {
      const data = JSON.parse(payload.toString());
      await this.recordCentralStatus.execute(mqttSiteId, data.state);
      return;
    }

    if (matchTopic("sites/+/central/sessions/events", topic)) {
      const data = JSON.parse(payload.toString());
      if (data.event !== "finished") return;
      await this.settleSession.execute({
        mqttSiteId,
        chargerId: data.charger_id,
        totalEnergyWh: data.total_energy_wh,
        endReason: data.reason,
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

    if (matchTopic("sites/+/central/substation", topic) || matchTopic("sites/+/central/alarms", topic)) {
      // Fuera de alcance de este recorte: se reenvían solo a logs por ahora.
      this.logger.log(`${topic}: ${payload.toString()}`);
    }
  }
}
