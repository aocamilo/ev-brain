/**
 * Reglas puras sobre imágenes de firmware y despliegues OTA. Sin Node, sin
 * Nest: solo bytes y strings (ver docs/70-operacion-y-despliegue.md).
 */

export type FirmwareTarget = "central" | "charger";

export const FIRMWARE_TARGETS: readonly FirmwareTarget[] = ["central", "charger"];

/** Tope duro: la partición OTA de una ESP32 de 4 MB de flash nunca supera esto. */
export const MAX_FIRMWARE_BYTES = 4 * 1024 * 1024;

/** Primer byte de toda imagen de aplicación ESP32 (esp_image_header_t.magic). */
export const ESP_IMAGE_MAGIC = 0xe9;

/** Versión tipo semver laxa ("2.0.1", "2.1.0-rc1") -- también se usa como nombre de archivo. */
const VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/;

export type FirmwareImageRejection = "empty_image" | "image_too_large" | "not_esp32_image";

export function validateFirmwareImage(bytes: Uint8Array): FirmwareImageRejection | null {
  if (bytes.length === 0) return "empty_image";
  if (bytes.length > MAX_FIRMWARE_BYTES) return "image_too_large";
  if (bytes[0] !== ESP_IMAGE_MAGIC) return "not_esp32_image";
  return null;
}

/** esp_image_header_t.chip_id (u16 LE en el byte 12) -> nombre. */
const ESP_CHIP_IDS: Record<number, string> = {
  0: "esp32",
  2: "esp32s2",
  5: "esp32c3",
  9: "esp32s3",
  12: "esp32c2",
  13: "esp32c6",
  16: "esp32h2",
};

/**
 * Para qué chip se compiló la imagen. Las placas de prueba (ESP32 clásica)
 * y los equipos reales (ESP32-S3) tienen imágenes incompatibles: el equipo
 * rechaza la de otro chip al final de la descarga ("mismatch chip ID").
 */
export function detectEspChip(bytes: Uint8Array): string {
  if (bytes.length < 24 || bytes[0] !== ESP_IMAGE_MAGIC) return "desconocido";
  return ESP_CHIP_IDS[bytes[12] | (bytes[13] << 8)] ?? "desconocido";
}

export function isValidFirmwareVersion(version: string): boolean {
  return VERSION_PATTERN.test(version);
}

export function isFirmwareTarget(value: string): value is FirmwareTarget {
  return (FIRMWARE_TARGETS as readonly string[]).includes(value);
}

// --- Estados de un despliegue OTA (uno por dispositivo destino). ---

export type OtaState = "pending" | "downloading" | "success" | "failed" | "rejected_busy";

/** Estados que puede reportar la central por central/ota/status. */
export const REPORTABLE_OTA_STATES: readonly OtaState[] = ["downloading", "success", "failed", "rejected_busy"];

const TERMINAL_STATES: readonly OtaState[] = ["success", "failed", "rejected_busy"];

export function isReportableOtaState(value: string): value is OtaState {
  return (REPORTABLE_OTA_STATES as readonly string[]).includes(value);
}

export function isTerminalOtaState(state: string): boolean {
  return (TERMINAL_STATES as readonly string[]).includes(state);
}

/**
 * ¿Debe aplicarse un reporte entrante sobre el estado actual? Un
 * "downloading" que llega después de un estado terminal es una reentrega
 * QoS 1 vieja o un mensaje fuera de orden -- no debe "revivir" el
 * despliegue. Un terminal sobre otro terminal sí se aplica (el último
 * reporte manda: p. ej. un reintento manual del lado de la central).
 */
export function shouldApplyOtaReport(current: string, incoming: OtaState): boolean {
  if (isTerminalOtaState(current) && !isTerminalOtaState(incoming)) return false;
  return true;
}

/**
 * Sin noticias del equipo durante este tiempo, un despliegue "pending" o
 * "downloading" se muestra como "timed_out" (equipo apagado, sin red, o se
 * reinició a mitad). La descarga reporta cada 10 %, así que 15 min de
 * silencio no es una descarga lenta. El link firmado dura ~1 h.
 */
export const OTA_STALE_AFTER_MS = 15 * 60_000;

/** Estado que ve el panel: el de la fila, o "timed_out" si quedó colgado. */
export type OtaDisplayState = OtaState | "timed_out";

/**
 * Se calcula al leer, nunca se guarda: la fila sigue "pending"/"downloading"
 * para que un reporte tardío del equipo (p. ej. success tras reconectar)
 * todavía se aplique.
 */
export function effectiveOtaState(state: string, updatedAt: Date, now: Date): OtaDisplayState {
  const open = state === "pending" || state === "downloading";
  if (open && now.getTime() - updatedAt.getTime() > OTA_STALE_AFTER_MS) return "timed_out";
  return state as OtaState;
}

export function normalizeProgressPct(state: OtaState, progressPct: unknown): number {
  if (state === "success") return 100;
  const value = typeof progressPct === "number" && Number.isFinite(progressPct) ? Math.round(progressPct) : 0;
  return Math.min(Math.max(value, 0), 100);
}
