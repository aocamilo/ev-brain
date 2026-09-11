import { decodeTelemetryBatch, TelemetryBatchDecodeError } from "./codecs/telemetry-batch.codec";
import { matchTopic } from "./topics";

/**
 * Convierte el payload crudo de un mensaje MQTT a texto legible para el
 * feed de actividad del admin. `telemetry/batch` es el único tópico
 * binario del protocolo (ver el codec) -- todo lo demás es JSON o texto
 * plano, se muestra tal cual llega.
 */
export function decodePayloadForDisplay(topic: string, payload: Buffer): string {
  if (matchTopic("sites/+/central/telemetry/batch", topic)) {
    try {
      return JSON.stringify(decodeTelemetryBatch(payload));
    } catch (err) {
      if (err instanceof TelemetryBatchDecodeError) {
        return `<telemetry batch ilegible, ${payload.length} bytes>`;
      }
      throw err;
    }
  }

  if (payload.length === 0) return "<vacío>";
  return payload.toString("utf-8");
}
