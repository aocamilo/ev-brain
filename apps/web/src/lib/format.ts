export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}

export function formatCurrentMa(ma: number): string {
  return `${(ma / 1000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} A`;
}

export function formatEnergyWh(wh: number): string {
  if (wh >= 1000) return `${(wh / 1000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} kWh`;
  return `${wh.toLocaleString("es-CO")} Wh`;
}

export function formatDateTime(iso: string | Date): string {
  const date = typeof iso === "string" ? new Date(iso) : iso;
  return date.toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
}

const REJECTION_REASONS: Record<string, string> = {
  no_charger_assigned: "No tienes un cargador asignado.",
  charger_not_registered: "El cargador no está registrado.",
  charger_unassigned: "El cargador no tiene un residente asignado.",
  charger_disabled: "El cargador está deshabilitado por el administrador.",
  insufficient_balance: "Saldo insuficiente para iniciar una carga.",
  already_charging: "Ya hay una carga en curso para este cargador.",
};

export function describeRejection(reason: string): string {
  return REJECTION_REASONS[reason] ?? `No se pudo autorizar la carga (${reason}).`;
}

const SITE_CONFIG_ERRORS: Record<string, string> = {
  not_found: "El conjunto no existe.",
  invalid_safety_factor: "El factor de seguridad debe estar entre 0 (exclusivo) y 1.",
  max_current_exceeds_capacity: "La corriente máxima del sitio no puede superar la capacidad instalada.",
  fallback_exceeds_max_current: "La corriente de respaldo no puede superar la corriente máxima del sitio.",
  invalid_price: "La tarifa por kWh debe ser mayor que cero.",
};

export function describeSiteConfigError(reason: string): string {
  return SITE_CONFIG_ERRORS[reason] ?? `Configuración inválida (${reason}).`;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toLocaleString("es-CO", { maximumFractionDigits: 2 })} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toLocaleString("es-CO", { maximumFractionDigits: 1 })} KB`;
  return `${bytes} B`;
}

const FIRMWARE_ERRORS: Record<string, string> = {
  not_esp32_image: "El archivo no es una imagen de aplicación ESP32 (debe empezar con el byte 0xE9).",
  image_too_large: "La imagen supera el máximo de 4 MB.",
  empty_image: "El archivo está vacío.",
  invalid_version: "Versión inválida (ej. 2.0.1).",
  invalid_target: "Destino inválido.",
  already_exists: "Ya existe un release con ese destino, versión y chip.",
  charger_not_found: "El cargador no está registrado en este conjunto.",
  charger_id_not_allowed: "Un release de central no se puede enviar a un cargador.",
  no_chargers: "No hay cargadores registrados en este conjunto.",
  release_not_found: "El release ya no existe.",
};

export function describeFirmwareError(reason: string): string {
  return FIRMWARE_ERRORS[reason] ?? `No se pudo completar la operación (${reason}).`;
}

/** Nombre legible del chip para el que se compiló un firmware. */
export function chipLabel(chip: string): string {
  const labels: Record<string, string> = {
    esp32: "ESP32 (placa de prueba)",
    esp32s3: "ESP32-S3",
    esp32s2: "ESP32-S2",
    esp32c3: "ESP32-C3",
  };
  return labels[chip] ?? chip;
}
