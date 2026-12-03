#include "config_store.h"

#include <Preferences.h>
#include <esp_random.h>

namespace config_store {

static Preferences prefs;

static constexpr const char* NS = "pintuev";

static String randomSecret(size_t len) {
  // Sin caracteres ambiguos (0/O, 1/l/I) para poder copiarla de una etiqueta.
  static const char ALPHA[] = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  String s;
  s.reserve(len);
  for (size_t i = 0; i < len; i++) s += ALPHA[esp_random() % (sizeof(ALPHA) - 1)];
  return s;
}

void begin(ChargerConfig& c) {
  prefs.begin(NS, false);
  c.chargerId = prefs.getUChar("chg_id", 0);
  if (c.chargerId > pintuev::MAX_CHARGERS) c.chargerId = 0;
  c.hasKey = prefs.getBytesLength("lan_key") == pintuev::LAN_KEY_SIZE &&
             prefs.getBytes("lan_key", c.lanKey, pintuev::LAN_KEY_SIZE) == pintuev::LAN_KEY_SIZE;
  c.wifiSsid = prefs.getString("wifi_ssid", "");
  c.wifiPass = prefs.getString("wifi_pass", "");
  c.adminPass = prefs.getString("admin_pass", "");
  c.apPass = prefs.getString("ap_pass", "");
  c.hwCapDa = prefs.getUShort("hw_cap_da", cfg::DEFAULT_HW_CAP_DA);
  c.role = prefs.getUChar("role", ROLE_SLAVE) == ROLE_INDIVIDUAL ? ROLE_INDIVIDUAL : ROLE_SLAVE;
  c.roleNext = c.role;
  if (c.hwCapDa < cfg::MIN_CURRENT_DA || c.hwCapDa > cfg::MAX_CURRENT_DA) c.hwCapDa = cfg::DEFAULT_HW_CAP_DA;

  // boot_ctr: se incrementa y persiste ANTES de emitir la primera trama, para
  // que (boot_ctr, seq) sea estrictamente creciente aunque seq vuelva a 0.
  c.bootCtr = static_cast<uint16_t>(prefs.getUShort("boot_ctr", 0) + 1);
  prefs.putUShort("boot_ctr", c.bootCtr);

  // Migración desde WALLESCLAVO2 (namespace "evse_data", kWh en double).
  if (!prefs.isKey("e_total_wh")) {
    Preferences legacy;
    if (legacy.begin("evse_data", true)) {
      double kwh = legacy.getDouble("kwh_total", 0.0);
      if (kwh > 0) prefs.putDouble("e_total_wh", kwh * 1000.0);
      // Credenciales WiFi del legacy, si no hay nuevas
      if (c.wifiSsid.isEmpty()) {
        c.wifiSsid = legacy.getString("home_ssid", "");
        c.wifiPass = legacy.getString("home_pass", "");
        if (!c.wifiSsid.isEmpty()) {
          prefs.putString("wifi_ssid", c.wifiSsid);
          prefs.putString("wifi_pass", c.wifiPass);
        }
      }
      legacy.end();
    }
  }
}

void ensureSecrets(ChargerConfig& c) {
  if (c.adminPass.length() < 8) {
    c.adminPass = randomSecret(10);
    prefs.putString("admin_pass", c.adminPass);
    Serial.println("[CONFIG] Contraseña admin generada (primer arranque).");
  }
  if (c.apPass.length() < 8) {
    c.apPass = randomSecret(12);
    prefs.putString("ap_pass", c.apPass);
    Serial.println("[CONFIG] Contraseña del AP generada (primer arranque).");
  }
}

bool provisioned(const ChargerConfig& c) {
  return c.hasKey && c.chargerId >= 1 && c.chargerId <= pintuev::MAX_CHARGERS;
}

bool setChargerId(ChargerConfig& c, long id) {
  if (id < 1 || id > pintuev::MAX_CHARGERS) return false;
  c.chargerId = static_cast<uint8_t>(id);
  prefs.putUChar("chg_id", c.chargerId);
  return true;
}

bool setLanKeyHex(ChargerConfig& c, const char* hex) {
  uint8_t k[pintuev::LAN_KEY_SIZE];
  if (!pintuev::parseHexKey(hex, k)) return false;
  memcpy(c.lanKey, k, sizeof(k));
  c.hasKey = prefs.putBytes("lan_key", k, sizeof(k)) == sizeof(k);
  memset(k, 0, sizeof(k));
  return c.hasKey;
}

bool setRole(ChargerConfig& c, uint8_t role) {
  if (role != ROLE_SLAVE && role != ROLE_INDIVIDUAL) return false;
  // Solo el modo guardado: el activo (c.role) no cambia en caliente porque el
  // enlace (LAN o maestro interno) se arma al arrancar.
  c.roleNext = role;
  prefs.putUChar("role", role);
  return true;
}

const char* roleName(uint8_t role) { return role == ROLE_INDIVIDUAL ? "individual" : "esclavo"; }

bool setWifi(ChargerConfig& c, const String& ssid, const String& pass) {
  if (ssid.isEmpty() || ssid.length() > 32 || pass.length() > 63) return false;
  c.wifiSsid = ssid;
  c.wifiPass = pass;
  prefs.putString("wifi_ssid", ssid);
  prefs.putString("wifi_pass", pass);
  return true;
}

void clearWifi(ChargerConfig& c) {
  c.wifiSsid = "";
  c.wifiPass = "";
  prefs.remove("wifi_ssid");
  prefs.remove("wifi_pass");
}

bool setAdminPass(ChargerConfig& c, const String& pass) {
  if (pass.length() < 8 || pass.length() > 63) return false;
  c.adminPass = pass;
  prefs.putString("admin_pass", pass);
  return true;
}

bool setApPass(ChargerConfig& c, const String& pass) {
  if (pass.length() < 8 || pass.length() > 63) return false;  // WPA2
  c.apPass = pass;
  prefs.putString("ap_pass", pass);
  return true;
}

bool setHwCapDa(ChargerConfig& c, long da) {
  if (da < cfg::MIN_CURRENT_DA || da > cfg::MAX_CURRENT_DA) return false;
  c.hwCapDa = static_cast<uint16_t>(da);
  prefs.putUShort("hw_cap_da", c.hwCapDa);
  return true;
}

double loadTotalWh() { return prefs.getDouble("e_total_wh", 0.0); }
void saveTotalWh(double wh) { prefs.putDouble("e_total_wh", wh); }

void loadHistory(uint32_t (&hist)[cfg::HISTORY_LEN]) {
  memset(hist, 0, sizeof(hist));
  if (prefs.getBytesLength("hist") == sizeof(hist)) prefs.getBytes("hist", hist, sizeof(hist));
}

void pushHistory(uint32_t (&hist)[cfg::HISTORY_LEN], uint32_t wh) {
  if (wh == 0) return;
  memmove(hist, hist + 1, sizeof(uint32_t) * (cfg::HISTORY_LEN - 1));
  hist[cfg::HISTORY_LEN - 1] = wh;
  prefs.putBytes("hist", hist, sizeof(hist));
}

void saveOpenSession(uint32_t sessionId, double startTotalWh) {
  prefs.putULong("sess_id", sessionId);
  prefs.putDouble("sess_start", startTotalWh);
}

bool loadOpenSession(uint32_t& sessionId, double& startTotalWh) {
  sessionId = prefs.getULong("sess_id", 0);
  startTotalWh = prefs.getDouble("sess_start", 0.0);
  return sessionId != 0;
}

void saveLastEnd(uint32_t sessionId, uint32_t energyWh, uint8_t reason) {
  prefs.putULong("last_sid", sessionId);
  prefs.putULong("last_wh", energyWh);
  prefs.putUChar("last_rsn", reason);
}

void loadLastEnd(uint32_t& sessionId, uint32_t& energyWh, uint8_t& reason) {
  sessionId = prefs.getULong("last_sid", 0);
  energyWh = prefs.getULong("last_wh", 0);
  reason = prefs.getUChar("last_rsn", 0);
}

// Ids de sesiones locales (autónomo): base aleatoria con el bit alto en 1
// para distinguirlas a simple vista de las del maestro.
uint32_t nextLocalSessionBase() { return 0x80000000u | (esp_random() & 0x7FFFFF00u); }

}  // namespace config_store
