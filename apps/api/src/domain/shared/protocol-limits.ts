/**
 * Rangos impuestos por el protocolo binario real de la central
 * (firmware/central/app/orchestrator.py, _AUTH_GRANT_FMT = "<HI"). Un valor
 * fuera de rango revienta struct.pack en el dispositivo — se clampea acá
 * antes de publicar auth/response, nunca en el dispositivo.
 */

export const U16_MAX = 65_535; // tope real de max_current_ma
export const U32_MAX = 4_294_967_295; // tope real (protocolo) de quota_wh

// Tope de negocio, mucho más bajo que U32_MAX: una cuota de energía
// razonable para una sola sesión de carga (200 kWh).
export const MAX_QUOTA_WH = 200_000;

// I_MIN de core/allocator.py — por debajo de esto el cargador no modula,
// directamente suspende (IEC 61851-1).
export const I_MIN_MA = 6_000;

// Cuota mínima para que autorizar tenga sentido — por debajo, denegar por
// saldo insuficiente en vez de otorgar una sesión que dura segundos.
export const MIN_GRANTABLE_QUOTA_WH = 500;
