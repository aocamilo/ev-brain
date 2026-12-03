#include "storage.h"

#include "default_ca.h"

#include <Preferences.h>
#include <esp_random.h>

#include "util.h"

namespace master {

using namespace pintuev;

Settings g_settings;
SiteConfig g_siteCfg;
uint8_t g_lanKey[LAN_KEY_SIZE];
bool g_lanKeyGeneratedNow = false;
uint16_t g_bootCtr = 0;

#ifdef PINTUEV_INDIVIDUAL
// El cargador del mismo chip usa "pintuev" con claves homónimas (admin_pass,
// boot_ctr, lan_key): el maestro va en su propio namespace.
static const char* NS = "pintuev_m";
#else
static const char* NS = "pintuev";
#endif

static void loadStr(Preferences& p, const char* key, char* out, size_t cap, const char* def) {
  String v = p.getString(key, def);
  strlcpy(out, v.c_str(), cap);
}

static void generateAdminPass(char* out, size_t len) {
  // Sin caracteres ambiguos (0/O, 1/l/I) para poder transcribirla del serial.
  static const char* alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const size_t n = strlen(alphabet);
  for (size_t i = 0; i < len; i++) out[i] = alphabet[esp_random() % n];
  out[len] = '\0';
}

void storageBegin() {
  Preferences p;
  p.begin(NS, false);

  // boot_ctr: se incrementa y persiste ANTES de emitir cualquier trama, para
  // que (boot_ctr, seq) sea siempre creciente en los cargadores (anti-replay).
  g_bootCtr = p.getUShort("boot_ctr", 0) + 1;
  p.putUShort("boot_ctr", g_bootCtr);

  // lan_key: 32 bytes aleatorios en el primer arranque.
  if (p.getBytesLength("lan_key") == LAN_KEY_SIZE) {
    p.getBytes("lan_key", g_lanKey, LAN_KEY_SIZE);
  } else {
    esp_fill_random(g_lanKey, LAN_KEY_SIZE);
    p.putBytes("lan_key", g_lanKey, LAN_KEY_SIZE);
    g_lanKeyGeneratedNow = true;
  }

  // Clave admin: por defecto, única por equipo (se imprime por serial).
  if (p.isKey("admin_pass")) {
    loadStr(p, "admin_pass", g_settings.adminPass, sizeof(g_settings.adminPass), "");
    g_settings.adminPassIsDefault = p.getBool("admin_def", false);
  } else {
    generateAdminPass(g_settings.adminPass, 10);
    g_settings.adminPassIsDefault = true;
    p.putString("admin_pass", g_settings.adminPass);
    p.putBool("admin_def", true);
  }

  // Un equipo recién flasheado ya apunta al servidor de producción (build
  // flags en platformio.ini + CA embebida): en sitio solo falta sitio/usuario/clave.
  loadStr(p, "mq_host", g_settings.mqttHost, sizeof(g_settings.mqttHost), PINTUEV_DEFAULT_MQTT_HOST);
  g_settings.mqttPort = p.getUShort("mq_port", PINTUEV_DEFAULT_MQTT_PORT);
  g_settings.mqttTls = p.getBool("mq_tls", PINTUEV_DEFAULT_MQTT_TLS != 0);
  g_settings.mqttTlsInsecure = p.getBool("mq_tls_insec", false);
  loadStr(p, "mq_user", g_settings.mqttUser, sizeof(g_settings.mqttUser), "");
  loadStr(p, "mq_pass", g_settings.mqttPass, sizeof(g_settings.mqttPass), "");
  loadStr(p, "site_id", g_settings.siteId, sizeof(g_settings.siteId), "");
  #ifdef PINTUEV_INDIVIDUAL
  // Individual = enchufar y cargar: el maestro pide autorización solo.
  g_settings.autoRequestOnPlug = p.getBool("auto_req", true);
#else
  g_settings.autoRequestOnPlug = p.getBool("auto_req", false);
#endif
  g_settings.localMode = p.getBool("local_mode", false);
  // isKey: "borrar CA" guarda "" a propósito, y eso NO debe volver a la embebida.
  g_settings.caPem = p.isKey("mq_ca") ? p.getString("mq_ca", "") : String(DEFAULT_MQTT_CA_PEM);
  g_settings.gridLines = p.getUChar("grid_lines", 0);
  if (g_settings.gridLines != 2 && g_settings.gridLines != 3) g_settings.gridLines = 0;

  memset(&g_siteCfg, 0, sizeof(g_siteCfg));
  if (p.getBytesLength("site_cfg") == sizeof(SiteConfig)) {
    p.getBytes("site_cfg", &g_siteCfg, sizeof(SiteConfig));
  }
  p.end();
}

void saveSettings() {
  Preferences p;
  p.begin(NS, false);
  p.putString("admin_pass", g_settings.adminPass);
  p.putBool("admin_def", g_settings.adminPassIsDefault);
  p.putString("mq_host", g_settings.mqttHost);
  p.putUShort("mq_port", g_settings.mqttPort);
  p.putBool("mq_tls", g_settings.mqttTls);
  p.putBool("mq_tls_insec", g_settings.mqttTlsInsecure);
  p.putString("mq_user", g_settings.mqttUser);
  p.putString("mq_pass", g_settings.mqttPass);
  p.putString("site_id", g_settings.siteId);
  p.putBool("auto_req", g_settings.autoRequestOnPlug);
  p.putBool("local_mode", g_settings.localMode);
  p.putString("mq_ca", g_settings.caPem);
  p.putUChar("grid_lines", g_settings.gridLines);
  p.end();
}

void saveSiteConfig() {
  Preferences p;
  p.begin(NS, false);
  p.putBytes("site_cfg", &g_siteCfg, sizeof(SiteConfig));
  p.end();
}

void loadSessions(PersistedSession* out, uint32_t* lastFinished, uint32_t& orderCtr) {
  memset(out, 0, sizeof(PersistedSession) * MAX_CHARGERS);
  memset(lastFinished, 0, sizeof(uint32_t) * MAX_CHARGERS);
  Preferences p;
  p.begin(NS, true);
  if (p.getBytesLength("sessions") == sizeof(PersistedSession) * MAX_CHARGERS) {
    p.getBytes("sessions", out, sizeof(PersistedSession) * MAX_CHARGERS);
  }
  if (p.getBytesLength("last_fin") == sizeof(uint32_t) * MAX_CHARGERS) {
    p.getBytes("last_fin", lastFinished, sizeof(uint32_t) * MAX_CHARGERS);
  }
  orderCtr = p.getULong("sess_order", 0);
  p.end();
}

void saveSessions(const PersistedSession* in, const uint32_t* lastFinished, uint32_t orderCtr) {
  Preferences p;
  p.begin(NS, false);
  p.putBytes("sessions", in, sizeof(PersistedSession) * MAX_CHARGERS);
  p.putBytes("last_fin", lastFinished, sizeof(uint32_t) * MAX_CHARGERS);
  p.putULong("sess_order", orderCtr);
  p.end();
}

void loadPendingFinished(PendingFinished* out) {
  memset(out, 0, sizeof(PendingFinished) * PENDING_FIN_SLOTS);
  Preferences p;
  p.begin(NS, true);
  if (p.getBytesLength("fin_pend") == sizeof(PendingFinished) * PENDING_FIN_SLOTS) {
    p.getBytes("fin_pend", out, sizeof(PendingFinished) * PENDING_FIN_SLOTS);
  }
  p.end();
}

void savePendingFinished(const PendingFinished* in) {
  Preferences p;
  p.begin(NS, false);
  p.putBytes("fin_pend", in, sizeof(PendingFinished) * PENDING_FIN_SLOTS);
  p.end();
}

bool loadPendingOta(PendingOta& out) {
  memset(&out, 0, sizeof(out));
  Preferences p;
  p.begin(NS, true);
  bool ok = p.getBytesLength("ota_pend") == sizeof(PendingOta) &&
            p.getBytes("ota_pend", &out, sizeof(PendingOta)) == sizeof(PendingOta) && out.valid;
  p.end();
  return ok;
}

void savePendingOta(const PendingOta& in) {
  Preferences p;
  p.begin(NS, false);
  p.putBytes("ota_pend", &in, sizeof(PendingOta));
  p.end();
}

void clearPendingOta() {
  Preferences p;
  p.begin(NS, false);
  p.remove("ota_pend");
  p.end();
}

void lanKeyHex(char out[2 * LAN_KEY_SIZE + 1]) { bytesToHex(g_lanKey, LAN_KEY_SIZE, out); }

void factoryResetStorage() {
  // Conserva boot_ctr: si volviera a 0, los cargadores rechazarían las tramas
  // del maestro por anti-replay hasta que ellos mismos reinicien.
  Preferences p;
  p.begin(NS, false);
  uint16_t ctr = p.getUShort("boot_ctr", 0);
  p.clear();
  p.putUShort("boot_ctr", ctr);
  p.end();
}

}  // namespace master
