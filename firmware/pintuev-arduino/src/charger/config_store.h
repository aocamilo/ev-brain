// =========================================================================
// Persistencia en NVS (namespace "pintuev"). Todo lo que en el legacy era
// constante de compilación (ID_CARGADOR, contraseña AP) ahora vive aquí.
// =========================================================================
#pragma once

#include <Arduino.h>

#include "config.h"
#include "pintuev_proto.h"

struct ChargerConfig {
  uint8_t chargerId = 0;  // 0 = sin provisionar (válido: 1..MAX_CHARGERS)
  bool hasKey = false;
  uint8_t lanKey[pintuev::LAN_KEY_SIZE] = {};
  String wifiSsid;
  String wifiPass;
  String adminPass;
  String apPass;
  uint16_t hwCapDa = cfg::DEFAULT_HW_CAP_DA;
  // Modo de operación (página de configuración / "setrole"), aplica al reiniciar:
  //   SLAVE      = esclavo de un maestro por la LAN (unidad, venta de carga)
  //   INDIVIDUAL = el mismo equipo habla con el servidor (maestro interno)
  uint8_t role = 0;      // el ACTIVO: fijo desde el arranque
  uint8_t roleNext = 0;  // el guardado: distinto de role = falta reiniciar
  uint16_t bootCtr = 0;  // ya incrementado para ESTE arranque
};

namespace config_store {

// Abre NVS, carga la config e incrementa/persiste boot_ctr.
void begin(ChargerConfig& c);
// Genera (si faltan) admin_pass y ap_pass aleatorios por equipo. Llamar con
// la radio WiFi ya encendida: esp_random() es RNG real solo con RF activa.
void ensureSecrets(ChargerConfig& c);

bool provisioned(const ChargerConfig& c);

bool setChargerId(ChargerConfig& c, long id);
bool setLanKeyHex(ChargerConfig& c, const char* hex);
bool setWifi(ChargerConfig& c, const String& ssid, const String& pass);
void clearWifi(ChargerConfig& c);
bool setAdminPass(ChargerConfig& c, const String& pass);
bool setApPass(ChargerConfig& c, const String& pass);
bool setHwCapDa(ChargerConfig& c, long da);
bool setRole(ChargerConfig& c, uint8_t role);  // persiste; el cambio aplica al reiniciar
constexpr uint8_t ROLE_SLAVE = 0;
constexpr uint8_t ROLE_INDIVIDUAL = 1;
const char* roleName(uint8_t role);

// Energía y sesión
double loadTotalWh();
void saveTotalWh(double wh);
void loadHistory(uint32_t (&hist)[cfg::HISTORY_LEN]);
void pushHistory(uint32_t (&hist)[cfg::HISTORY_LEN], uint32_t wh);
void saveOpenSession(uint32_t sessionId, double startTotalWh);  // id 0 = ninguna
bool loadOpenSession(uint32_t& sessionId, double& startTotalWh);
void saveLastEnd(uint32_t sessionId, uint32_t energyWh, uint8_t reason);
void loadLastEnd(uint32_t& sessionId, uint32_t& energyWh, uint8_t& reason);
uint32_t nextLocalSessionBase();

}  // namespace config_store
