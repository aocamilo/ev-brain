import { TelemetryReading } from "../../../application/ports/telemetry.repository";

const HEADER_SIZE = 2; // count(u16)
const ITEM_SIZE = 6; // charger_id(u16) + current_ma(u16) + energy_wh_delta(u16)

export class TelemetryBatchDecodeError extends Error {}

/**
 * Espejo exacto de struct.pack_into("<H", ...) / "<HHH" en
 * firmware/central/app/orchestrator.py::telemetry_tick — el único tópico
 * MQTT binario de todo el protocolo (docs/20-protocolo-mqtt.md), por una
 * razón de memoria real encontrada en hardware, no una preferencia de
 * diseño: json.dumps sobre hasta 60 lecturas fragmentaba el heap de la
 * ESP32-WROOM y provocaba MemoryError.
 */
export function decodeTelemetryBatch(buf: Buffer): TelemetryReading[] {
  if (buf.length < HEADER_SIZE) {
    throw new TelemetryBatchDecodeError(`buffer demasiado corto para el encabezado: ${buf.length} bytes`);
  }

  const count = buf.readUInt16LE(0);
  const expectedLength = HEADER_SIZE + count * ITEM_SIZE;
  if (buf.length < expectedLength) {
    throw new TelemetryBatchDecodeError(
      `buffer trunco: se esperaban ${expectedLength} bytes para ${count} lecturas, llegaron ${buf.length}`,
    );
  }

  const readings: TelemetryReading[] = [];
  for (let i = 0; i < count; i++) {
    const offset = HEADER_SIZE + i * ITEM_SIZE;
    readings.push({
      chargerId: buf.readUInt16LE(offset),
      currentMa: buf.readUInt16LE(offset + 2),
      energyWhDelta: buf.readUInt16LE(offset + 4),
    });
  }
  return readings;
}
