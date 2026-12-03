// =========================================================================
// PINTU EV — Maestro (central) ESP32-S3: constantes de aplicación.
//
// Las constantes del protocolo LAN (intervalos, timeouts, MAX_CHARGERS) NO
// van aquí: viven en lib/pintuev_proto/src/pintuev_proto.h, que es la fuente
// única compartida con el firmware del cargador.
// =========================================================================
#pragma once

#include <stdint.h>

#ifndef FW_VERSION
#define FW_VERSION "0.0.0-dev"
#endif

namespace master {

// --- Sesiones -----------------------------------------------------------
constexpr uint32_t AUTH_TIMEOUT_MS        = 10UL * 60UL * 1000UL;  // autorizado pero el EV nunca se conectó
constexpr uint32_t STOP_ACK_TIMEOUT_MS    = 10000;  // espera de la telemetría con last_session_id tras un stop
constexpr uint32_t AUTO_REQ_RETRY_MS      = 30000;  // reintento de auth/request (auto_request_on_plug)
constexpr uint8_t  AUTO_REQ_MAX_ATTEMPTS  = 3;
constexpr uint32_t OFFLINE_FALLBACK_MS    = 20000;  // individual: sin servidor tras enchufar => carga local
constexpr uint32_t ENERGY_PERSIST_MS      = 5UL * 60UL * 1000UL;   // snapshot de energía de sesión a NVS
constexpr uint8_t  HISTORY_LEN            = 10;     // sesiones recientes para la web

// --- Reparto de carga ---------------------------------------------------
constexpr uint32_t I_MIN_MA               = 6000;   // mínimo operable IEC 61851-1
constexpr uint32_t I_MAX_MA               = 48000;  // tope del protocolo (480 dA)
constexpr uint32_t REBALANCE_INTERVAL_MS  = 1000;
// Config de sitio por defecto si nunca llegó central/config (conservadora).
constexpr uint32_t DEFAULT_MAX_SITE_MA    = 32000;
constexpr float    DEFAULT_SAFETY_FACTOR  = 0.9f;
constexpr uint32_t DEFAULT_FALLBACK_MA    = 16000;

// --- Medidor de acometida (grid.cpp, PZEM en L1/L2/L3) -------------------
constexpr uint32_t GRID_READ_GAP_MS       = 300;    // pausa entre consultas a cada PZEM (una línea por vez)
constexpr uint32_t GRID_STALE_MS          = 10000;  // sin lectura válida de alguna línea => presupuesto de fallback
constexpr uint32_t GRID_RAMP_UP_MA_PER_S  = 2000;   // subida máx. del presupuesto (bajar es inmediato)
constexpr uint32_t GRID_REPORT_MS         = 5000;   // central/grid al servidor

// --- Uplink MQTT --------------------------------------------------------
constexpr uint32_t MQTT_BACKOFF_MIN_MS    = 1000;
constexpr uint32_t MQTT_BACKOFF_MAX_MS    = 60000;
constexpr uint16_t MQTT_KEEPALIVE_S       = 30;
constexpr uint32_t TELEMETRY_BATCH_MS     = 5000;
constexpr uint32_t INVENTORY_PERIOD_MS    = 60000;
constexpr uint32_t INVENTORY_MIN_GAP_MS   = 1000;   // anti-ráfaga al publicar por cambio

// --- OTA ----------------------------------------------------------------
constexpr uint32_t OTA_RECENT_START_MS    = 60000;  // no actualizar el maestro si una sesión arrancó hace < 60 s
constexpr uint32_t OTA_VERIFY_WINDOW_MS   = 120000; // ventana para confirmar la imagen nueva (MQTT conectado)
constexpr uint32_t OTA_RELAY_RETRY_MS     = 1000;   // reenvío de la trama OTA al cargador
constexpr uint8_t  OTA_RELAY_MAX_TRIES    = 10;
constexpr uint32_t OTA_HTTP_TIMEOUT_MS    = 15000;

// --- Red / web ----------------------------------------------------------
constexpr const char* HOSTNAME            = "pintuev-maestro";
constexpr const char* MDNS_NAME           = "pintuev";
constexpr const char* AP_NAME             = "PINTUEV-MAESTRO-SETUP";
constexpr uint16_t    WIFI_PORTAL_TIMEOUT_S = 180;
constexpr const char* WEB_USER            = "admin";
// Cabecera obligatoria en todo POST: un formulario de otro origen no puede
// ponerla sin preflight CORS (que no respondemos) => mitiga CSRF aun cuando
// el navegador tenga cacheadas las credenciales Basic.
constexpr const char* CSRF_HEADER         = "X-PintuEV";

}  // namespace master
