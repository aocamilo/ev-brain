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
