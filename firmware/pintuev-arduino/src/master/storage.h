// =========================================================================
// Persistencia en NVS (namespace "pintuev", el mismo que define el protocolo
// para "lan_key"). Todo lo que debe sobrevivir a un reinicio del maestro:
// credenciales, config de servidor, lan_key, boot_ctr, config de sitio,
// autorizaciones activas, eventos "finished" no confirmados y OTA pendiente.
//
// Las estructuras se guardan como blob; si el tamaño no coincide (cambió el
// layout entre versiones de firmware) se ignoran y se arranca en limpio.
// =========================================================================
#pragma once

#include <Arduino.h>

#include "pintuev_proto.h"

namespace master {

struct Settings {
  char adminPass[33];
  bool adminPassIsDefault;
  char mqttHost[65];
  uint16_t mqttPort;
  bool mqttTls;
  bool mqttTlsInsecure;  // TLS sin verificar certificado: SOLO pruebas
  char mqttUser[65];
  char mqttPass[65];     // nunca se devuelve al navegador
  char siteId[65];
  bool autoRequestOnPlug;
  bool localMode;        // "modo local/pruebas": habilita inicio desde la web con servidor configurado
  String caPem;          // CA del broker (PEM), vacío = sin CA
  uint8_t gridLines;     // medidor de acometida: 0 = no, 2 = monofásico L1+L2, 3 = trifásico (grid.h)
};

// Última config recibida en sites/{site}/central/config (retained).
struct SiteConfig {
  uint8_t valid;
  uint32_t maxSiteCurrentMa;
  float safetyFactor;
  uint32_t staticFallbackMa;
  uint32_t tariffPerKwh;
  // Capacidad física de la acometida POR LÍNEA (breaker/trafo), en mA. Con
  // medidor de acometida el presupuesto EV se limita a esta × safety_factor
  // menos lo que ya consume cada línea. 0 = no informada.
  uint32_t siteCapacityMa;
};

enum class SessionPhase : uint8_t { NONE = 0, ACTIVE = 1, STOPPING = 2 };
enum class SessionOrigin : uint8_t { SERVER = 0, LOCAL = 1 };

struct PersistedSession {
  uint32_t id;
  uint32_t maxCurrentMa;
  uint32_t quotaWh;
  uint32_t order;          // orden de llegada (FIFO del reparto)
  uint32_t lastEnergyWh;   // último session_energy_wh conocido
  uint8_t  phase;          // SessionPhase
  uint8_t  started;        // ya se vio estado C
  uint8_t  evSeen;         // el EV se conectó alguna vez (cancela auth_timeout)
  uint8_t  origin;         // SessionOrigin
};

constexpr uint8_t PENDING_FIN_SLOTS = 8;
struct PendingFinished {
  uint8_t  valid;
  uint8_t  chargerId;
  uint32_t sessionId;
  uint32_t energyWh;
  char     reason[20];
};

struct PendingOta {
  uint8_t  valid;
  uint32_t otaId;
  char     version[pintuev::FW_VERSION_LEN];
};

extern Settings g_settings;
extern SiteConfig g_siteCfg;
extern uint8_t g_lanKey[pintuev::LAN_KEY_SIZE];
extern bool g_lanKeyGeneratedNow;  // se generó en este arranque
extern uint16_t g_bootCtr;

// Carga todo; genera lan_key / clave admin si faltan; incrementa boot_ctr.
// Llamar con la radio WiFi ya encendida (esp_fill_random es RNG real solo con RF activa).
void storageBegin();
void saveSettings();
void saveSiteConfig();

void loadSessions(PersistedSession* out, uint32_t* lastFinished, uint32_t& orderCtr);
void saveSessions(const PersistedSession* in, const uint32_t* lastFinished, uint32_t orderCtr);

void loadPendingFinished(PendingFinished* out);
void savePendingFinished(const PendingFinished* in);

bool loadPendingOta(PendingOta& out);
void savePendingOta(const PendingOta& in);
void clearPendingOta();

void lanKeyHex(char out[2 * pintuev::LAN_KEY_SIZE + 1]);
void factoryResetStorage();

}  // namespace master
