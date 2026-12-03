#include "web.h"

#include <ArduinoJson.h>
#include <WebServer.h>
#include <WiFi.h>

#include "app_config.h"
#include "grid.h"
#include "lan.h"
#include "ota.h"
#include "sessions.h"
#include "storage.h"
#include "uplink.h"
#include "util.h"
#include "web_ui.h"

namespace master {

using namespace pintuev;

namespace {

#ifdef PINTUEV_INDIVIDUAL
WebServer s_server(8080);  // el 80 es del panel del cargador (mismo chip)
#else
WebServer s_server(80);
#endif

// Toda ruta pasa por aquí: sin credenciales válidas no se ve ni el HTML.
bool authorized() {
  if (s_server.authenticate(WEB_USER, g_settings.adminPass)) return true;
  s_server.requestAuthentication(BASIC_AUTH, "PINTU EV Maestro");
  return false;
}

bool authorizedPost() {
  if (!authorized()) return false;
  if (s_server.method() != HTTP_POST || !s_server.hasHeader(CSRF_HEADER)) {
    s_server.send(403, "text/plain", "POST con cabecera X-PintuEV requerido");
    return false;
  }
  return true;
}

const char* phaseText(SessionPhase p) {
  switch (p) {
    case SessionPhase::ACTIVE: return "active";
    case SessionPhase::STOPPING: return "stopping";
    default: return "none";
  }
}

void handleRoot() {
  if (!authorized()) return;
  s_server.sendHeader("Cache-Control", "no-store");
  s_server.send_P(200, "text/html", INDEX_HTML);
}

void handleStatus() {
  if (!authorized()) return;
  JsonDocument doc;
  doc["fw"] = FW_VERSION;
  doc["uptime_s"] = millis() / 1000;
  doc["ip"] = WiFi.localIP().toString();
  doc["admin_default"] = g_settings.adminPassIsDefault;
  doc["auto_request_on_plug"] = g_settings.autoRequestOnPlug;
  doc["local_mode"] = g_settings.localMode;
  doc["local_allowed"] = sessionsLocalAllowed();
  doc["budget_ma"] = sessionsBudgetMa();
  doc["budget_source"] = sessionsBudgetSource();
  {
    GridSnapshot g;
    gridSnapshot(g);
    JsonObject go = doc["grid"].to<JsonObject>();
    go["lines"] = g.lines;
    go["mode"] = gridModeText(g.lines);
    go["fresh"] = g.fresh;
    go["limited"] = sessionsGridLimited();
    go["total_w"] = g.totalW;
    go["total_va"] = g.totalVa;
    go["capacity_ma"] = g_siteCfg.siteCapacityMa;
    JsonArray la = go["l"].to<JsonArray>();
    for (uint8_t k = 0; k < g.lines; k++) {
      JsonObject o = la.add<JsonObject>();
      o["ok"] = g.l[k].ok;
      o["v"] = g.l[k].v;
      o["i"] = g.l[k].i;
      o["w"] = g.l[k].w;
      o["pf"] = g.l[k].pf;
      o["hz"] = g.l[k].hz;
    }
  }
  doc["ota"] = otaCentralStateText();
  doc["pending_finished"] = sessionsPendingFinishedCount();
  doc["boot_ctr"] = g_bootCtr;
  char key[2 * LAN_KEY_SIZE + 1];
  lanKeyHex(key);
  doc["lan_key"] = key;

  JsonObject m = doc["mqtt"].to<JsonObject>();
  m["state"] = uplinkStateText();
  m["host"] = g_settings.mqttHost;
  m["port"] = g_settings.mqttPort;
  m["tls"] = g_settings.mqttTls;
  m["tls_insecure"] = g_settings.mqttTlsInsecure;
  m["user"] = g_settings.mqttUser;
  m["pass_set"] = g_settings.mqttPass[0] != '\0';  // la contraseña NUNCA sale del equipo
  m["ca_set"] = g_settings.caPem.length() > 0;
  m["site"] = g_settings.siteId;

  JsonObject sc = doc["site_cfg"].to<JsonObject>();
  sc["valid"] = g_siteCfg.valid != 0;
  sc["max_site_current_ma"] = g_siteCfg.maxSiteCurrentMa;
  sc["safety_factor"] = g_siteCfg.safetyFactor;
  sc["static_fallback_current_ma"] = g_siteCfg.staticFallbackMa;
  sc["tariff_per_kwh"] = g_siteCfg.tariffPerKwh;
  sc["site_capacity_ma"] = g_siteCfg.siteCapacityMa;

  JsonArray arr = doc["chargers"].to<JsonArray>();
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    const ChargerInfo& c = g_chargers[id];
    const TelemetryPayload& t = c.tel;
    JsonObject o = arr.add<JsonObject>();
    o["id"] = id;
    o["online"] = chargerOnline(id);
    o["seen"] = c.seen;
    o["ip"] = c.seen ? c.ip.toString() : "";
    o["state"] = evseStateToString(static_cast<EvseState>(t.state));
    o["mode"] = t.mode == 1 ? "autonomous" : "slave";
    o["fw_version"] = t.fw_version;
    o["pilot_v"] = t.pilot_mv / 1000.0f;
    o["grid_v"] = t.grid_dv / 10.0f;
    o["current_a"] = t.current_ma / 1000.0f;
    o["power_w"] = t.power_w;
    o["pf"] = t.pf_milli / 1000.0f;
    o["applied_current_a"] = t.applied_current_da / 10.0f;
    o["energy_total_wh"] = t.energy_total_wh;
    o["session_energy_wh"] = t.session_energy_wh;
    o["session_seconds"] = t.session_seconds;
    o["hmac_rejects"] = c.hmacRejects;
    o["replay_rejects"] = c.replayRejects;
    JsonObject f = o["flags"].to<JsonObject>();
    f["pzem_ok"] = (t.flags & TF_PZEM_OK) != 0;
    f["relay_closed"] = (t.flags & TF_RELAY_CLOSED) != 0;
    f["watchdog"] = (t.flags & TF_WATCHDOG) != 0;
    const Session& s = g_sessions[id];
    if (s.phase != SessionPhase::NONE) {
      JsonObject so = o["session"].to<JsonObject>();
      so["id"] = s.id;
      so["phase"] = phaseText(s.phase);
      so["origin"] = s.origin == SessionOrigin::LOCAL ? "local" : "server";
      so["max_a"] = s.maxCurrentMa / 1000.0f;
      so["offered_a"] = s.offeredDa / 10.0f;
      so["quota_wh"] = s.quotaWh;
      so["started"] = s.started;
      so["paused"] = s.phase == SessionPhase::ACTIVE && s.offeredDa == 0;
      so["energy_wh"] = s.lastEnergyWh;
    }
  }
  JsonArray h = doc["history"].to<JsonArray>();
  for (uint8_t i = 0; i < sessionsHistoryCount(); i++) {
    const HistoryEntry& e = sessionsHistoryAt(i);
    JsonObject o = h.add<JsonObject>();
    o["charger_id"] = e.chargerId;
    o["session_id"] = e.sessionId;
    o["energy_wh"] = e.energyWh;
    o["seconds"] = e.seconds;
    o["reason"] = e.reason;
    o["origin"] = e.origin == SessionOrigin::LOCAL ? "local" : "server";
  }
  String out;
  serializeJson(doc, out);
  s_server.sendHeader("Cache-Control", "no-store");
  s_server.send(200, "application/json", out);
}

void handleControl() {
  if (!authorizedPost()) return;
  const int id = s_server.arg("id").toInt();
  const String action = s_server.arg("action");
  String err;
  bool ok = false;
  if (action == "start") ok = sessionsLocalStart((uint8_t)id, s_server.arg("amps").toFloat(), err);
  else if (action == "stop") ok = sessionsLocalStop((uint8_t)id, err);
  else err = "acción inválida";
  s_server.send(ok ? 200 : 400, "text/plain", ok ? "OK" : err);
}

bool copyArg(const char* name, char* dst, size_t cap) {
  if (!s_server.hasArg(name)) return true;
  const String v = s_server.arg(name);
  if (v.length() >= cap) return false;
  strlcpy(dst, v.c_str(), cap);
  return true;
}

void handleServer() {
  if (!authorizedPost()) return;
  Settings n = g_settings;
  bool ok = copyArg("host", n.mqttHost, sizeof(n.mqttHost)) && copyArg("user", n.mqttUser, sizeof(n.mqttUser)) &&
            copyArg("site", n.siteId, sizeof(n.siteId));
  // Contraseña vacía = conservar la guardada (el navegador nunca la conoce).
  if (ok && s_server.arg("pass").length() > 0) ok = copyArg("pass", n.mqttPass, sizeof(n.mqttPass));
  if (!ok) return s_server.send(400, "text/plain", "campo demasiado largo");
  // En el broker de producción el usuario MQTT ES el site_id: vacío = igual al sitio.
  if (n.mqttUser[0] == '\0') strlcpy(n.mqttUser, n.siteId, sizeof(n.mqttUser));
  if (n.siteId[0] == '\0' || strchr(n.siteId, '/') || strchr(n.siteId, '+') || strchr(n.siteId, '#')) {
    return s_server.send(400, "text/plain", "mqtt_site_id inválido");
  }
  const long port = s_server.hasArg("port") && s_server.arg("port").length() ? s_server.arg("port").toInt() : 0;
  n.mqttTls = s_server.arg("tls") == "1";
  n.mqttTlsInsecure = s_server.arg("tls_insecure") == "1";
  n.mqttPort = (port > 0 && port < 65536) ? (uint16_t)port : (n.mqttTls ? 8883 : 1883);
  n.autoRequestOnPlug = s_server.arg("auto_req") == "1";
  n.localMode = s_server.arg("local_mode") == "1";
  if (s_server.arg("clear_ca") == "1") n.caPem = "";
  const String ca = s_server.arg("ca");
  if (ca.length() > 0) {
    if (ca.indexOf("-----BEGIN CERTIFICATE-----") < 0 || ca.length() > 3900) {
      return s_server.send(400, "text/plain", "CA PEM inválida (o > 3900 bytes)");
    }
    n.caPem = ca;
  }
  g_settings = n;
  saveSettings();
  s_server.send(200, "text/plain", "OK");
  scheduleRestart(1000);  // el cliente MQTT se arma con la config al arrancar
}

void handleGrid() {
  if (!authorizedPost()) return;
  const long n = s_server.arg("lines").toInt();
  if (n != 0 && n != 2 && n != 3) return s_server.send(400, "text/plain", "lines debe ser 0, 2 o 3");
  gridSetLines((uint8_t)n);  // sin reinicio: la tarea de lectura toma el cambio sola
  s_server.send(200, "text/plain", "OK");
}

void handlePassword() {
  if (!authorizedPost()) return;
  const String p = s_server.arg("pass");
  if (p.length() < 8 || p.length() >= sizeof(g_settings.adminPass)) {
    return s_server.send(400, "text/plain", "la clave debe tener entre 8 y 32 caracteres");
  }
  strlcpy(g_settings.adminPass, p.c_str(), sizeof(g_settings.adminPass));
  g_settings.adminPassIsDefault = false;
  saveSettings();
  s_server.send(200, "text/plain", "OK");
}

}  // namespace

void webBegin() {
  const char* headers[] = {CSRF_HEADER};
  s_server.collectHeaders(headers, 1);
  s_server.on("/", HTTP_GET, handleRoot);
  s_server.on("/api/status", HTTP_GET, handleStatus);
  s_server.on("/api/control", handleControl);
  s_server.on("/api/server", handleServer);
  s_server.on("/api/password", handlePassword);
  s_server.on("/api/grid", handleGrid);
  s_server.onNotFound([] {
    if (!authorized()) return;
    s_server.send(404, "text/plain", "No encontrado");
  });
  s_server.begin();
}

void webLoop() { s_server.handleClient(); }

}  // namespace master
