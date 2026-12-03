#include "web.h"

#include <Update.h>
#include <WebServer.h>
#include <WiFi.h>

#include "app.h"
#include "ota.h"
#include "pilot_hw.h"
#include "web_ui.h"
#include "../master/storage.h"
#include "../master/uplink.h"

namespace web {

namespace {

WebServer server(80);

constexpr const char* ADMIN_USER = "admin";

// Sin cabecera WWW-Authenticate a propósito: el panel manda la cabecera por
// fetch() y así el navegador no abre su diálogo nativo. curl -u funciona igual.
bool requireAdmin() {
  if (server.authenticate(ADMIN_USER, app.cfg.adminPass.c_str())) return true;
  server.send(401, "text/plain", "No autorizado");
  return false;
}

bool requireAutonomous() {
  if (!app.slaveMode) return true;
  server.send(403, "text/plain", "Bloqueado en modo esclavo: lo comanda el maestro");
  return false;
}

String jsonEscape(const String& s) {
  String o;
  o.reserve(s.length() + 4);
  for (size_t i = 0; i < s.length(); i++) {
    char c = s[i];
    if (c == '"' || c == '\\') {
      o += '\\';
      o += c;
    } else if (static_cast<uint8_t>(c) < 0x20) {
      char b[8];
      snprintf(b, sizeof(b), "\\u%04x", c);
      o += b;
    } else {
      o += c;
    }
  }
  return o;
}

const char* b(bool v) { return v ? "true" : "false"; }

void handleIndex() { server.send_P(200, "text/html", INDEX_HTML); }
void handleSetupPage() { server.send_P(200, "text/html", SETUP_HTML); }

void handleApi() {
  const Measurements& m = app.meter.m();
  const SessionManager& s = app.session;
  const double total = app.meter.totalWh();
  const bool wifiOk = WiFi.status() == WL_CONNECTED;
  char buf[160];
  String j;
  j.reserve(1400);
  j += '{';
  j += "\"modoAutonomo\":"; j += b(!app.slaveMode);
  j += ",\"idCargador\":"; j += app.cfg.chargerId;
  j += ",\"claveLan\":"; j += b(app.cfg.hasKey);
  j += ",\"provisionado\":"; j += b(config_store::provisioned(app.cfg));
  j += ",\"watchdog\":"; j += b(s.watchdog());
  j += ",\"sesionActiva\":"; j += b(s.active());
  j += ",\"armado\":"; j += b(s.armed());
  j += ",\"pausa\":"; j += b(s.paused());
  j += ",\"sobrecorriente\":"; j += b(s.overcurrent());
  j += ",\"ota\":"; j += b(ota::inProgress() || app.localUpload);
  j += ",\"estadoEvse\":\""; j += app.fsm.name(); j += '"';
  j += ",\"releCerrado\":"; j += b(pilot_hw::relayClosed());
  snprintf(buf, sizeof(buf), ",\"voltajeCP\":%.2f,\"potencia\":%.1f,\"corriente\":%.2f,\"voltaje\":%.1f,\"factorPotencia\":%.2f",
           pilot_hw::lastCp(), m.power, m.current, m.voltage, m.pf);
  j += buf;
  j += ",\"pzemOk\":"; j += b(m.pzemOk);
  snprintf(buf, sizeof(buf), ",\"energiaSesionWh\":%lu,\"energiaTotalWh\":%lu,\"tSesion\":%lu",
           static_cast<unsigned long>(s.sessionEnergyWh(total)), static_cast<unsigned long>(total),
           static_cast<unsigned long>(s.sessionSeconds()));
  j += buf;
  snprintf(buf, sizeof(buf), ",\"ampAplicadaDa\":%u,\"ampLocalDa\":%u,\"topeHwDa\":%u,\"limKwh\":%.2f,\"limHoras\":%.2f",
           s.appliedCurrentDa(), s.localCurrentDa(), app.cfg.hwCapDa, s.localLimitWh() / 1000.0,
           s.localLimitSeconds() / 3600.0);
  j += buf;
  snprintf(buf, sizeof(buf), ",\"sessionId\":%lu,\"ultimaSesion\":{\"id\":%lu,\"wh\":%lu,\"motivo\":\"%s\"}",
           static_cast<unsigned long>(s.sessionId()), static_cast<unsigned long>(s.lastEnd().sessionId),
           static_cast<unsigned long>(s.lastEnd().energyWh),
           s.lastEnd().reason == pintuev::EndReason::NONE ? "" : pintuev::endReasonToString(s.lastEnd().reason));
  j += buf;
  j += ",\"wifiConectado\":"; j += b(wifiOk);
  j += ",\"wifiSsid\":\""; j += jsonEscape(wifiOk ? WiFi.SSID() : String("Ninguna")); j += '"';
  j += ",\"wifiIp\":\""; j += wifiOk ? WiFi.localIP().toString() : String("--"); j += '"';
  j += ",\"apSsid\":\""; j += jsonEscape(WiFi.softAPSSID()); j += '"';
  j += ",\"sesionesWh\":[";
  for (int i = 0; i < cfg::HISTORY_LEN; i++) {
    if (i) j += ',';
    j += app.history[i];
  }
  j += "]";
  // Modo de operación y conexión al servidor (la del maestro interno).
  j += ",\"rol\":\""; j += config_store::roleName(app.cfg.role); j += '"';
  j += ",\"rolGuardado\":\""; j += config_store::roleName(app.cfg.roleNext); j += '"';
  j += ",\"servidor\":{\"estado\":\"";
  j += appIndividual() ? master::uplinkStateText() : "inactivo (modo esclavo)";
  j += "\",\"host\":\""; j += jsonEscape(master::g_settings.mqttHost);
  j += "\",\"sitio\":\""; j += jsonEscape(master::g_settings.siteId);
  j += "\",\"claveGuardada\":"; j += b(master::g_settings.mqttPass[0] != '\0');
  j += '}';
  j += ",\"fw\":\"" FW_VERSION "\"";
  j += ",\"uptime\":"; j += static_cast<unsigned long>(millis() / 1000);
  j += '}';
  server.send(200, "application/json", j);
}

void handleSetAmp() {
  if (!requireAdmin() || !requireAutonomous()) return;
  long v = server.arg("val").toInt();
  if (v != 8 && v != 16 && v != 24 && v != 32 && v != 40) {
    server.send(400, "text/plain", "Valor inválido");
    return;
  }
  app.session.setLocalCurrentDa(static_cast<uint16_t>(v * 10));  // el tope de hardware se aplica en SessionManager
  server.send(200, "text/plain", "OK");
}

void handleSetPower() {
  if (!requireAdmin() || !requireAutonomous()) return;
  if (!server.hasArg("state")) {
    server.send(400, "text/plain", "Falta state");
    return;
  }
  app.session.localArm(server.arg("state").toInt() == 1, app.meter.totalWh());
  server.send(200, "text/plain", "OK");
}

void handleSetLimit() {
  if (!requireAdmin() || !requireAutonomous()) return;
  uint32_t wh = app.session.localLimitWh();
  uint32_t secs = app.session.localLimitSeconds();
  if (server.hasArg("kwh")) {
    float k = server.arg("kwh").toFloat();
    wh = k > 0 ? static_cast<uint32_t>(k * 1000.0f) : 0;
  }
  if (server.hasArg("horas")) {
    float h = server.arg("horas").toFloat();
    secs = h > 0 ? static_cast<uint32_t>(h * 3600.0f) : 0;
  }
  app.session.setLocalLimits(wh, secs);
  server.send(200, "text/plain", "OK");
}

// Escaneo asíncrono: scanNetworks() síncrono bloquearía el loop ~2-3 s y con
// él la re-evaluación de las salidas de seguridad.
void handleScanWifi() {
  if (!requireAdmin()) return;
  int n = WiFi.scanComplete();
  if (n == WIFI_SCAN_FAILED) {
    WiFi.scanNetworks(true);
    server.send(200, "application/json", "{\"scanning\":true}");
    return;
  }
  if (n == WIFI_SCAN_RUNNING) {
    server.send(200, "application/json", "{\"scanning\":true}");
    return;
  }
  String j = "{\"scanning\":false,\"redes\":[";
  for (int i = 0; i < n; i++) {
    if (i) j += ',';
    j += '"';
    j += jsonEscape(WiFi.SSID(i));
    j += '"';
  }
  j += "]}";
  WiFi.scanDelete();  // el próximo pedido lanza un escaneo nuevo
  server.send(200, "application/json", j);
}

void handleSetHomeWifi() {
  if (!requireAdmin()) return;
  if (!config_store::setWifi(app.cfg, server.arg("ssid"), server.arg("pass"))) {
    server.send(400, "text/plain", "Datos inválidos");
    return;
  }
  server.send(200, "text/plain", "Guardado. Intentando conectar...");
  appConnectWifi();
}

void handleResetWifi() {
  if (!requireAdmin()) return;
  config_store::clearWifi(app.cfg);
  server.send(200, "text/plain", "Red olvidada. Reiniciando en modo AP...");
  appScheduleReboot(500);
}

void handleSetup() {
  if (!requireAdmin()) return;
  const bool touchesLan = server.hasArg("id") || server.hasArg("key");
  if (touchesLan && app.session.active()) {
    server.send(409, "text/plain", "Hay una sesión activa: no se puede cambiar ID/clave ahora");
    return;
  }
  String msg;
  bool ok = true;
  if (server.hasArg("id")) {
    if (config_store::setChargerId(app.cfg, server.arg("id").toInt())) msg += "ID guardado. ";
    else { ok = false; msg += "ID inválido (1-4). "; }
  }
  if (server.hasArg("key")) {
    if (config_store::setLanKeyHex(app.cfg, server.arg("key").c_str())) msg += "Clave LAN guardada. ";
    else { ok = false; msg += "Clave inválida (64 hex). "; }
  }
  if (server.hasArg("cap")) {
    if (config_store::setHwCapDa(app.cfg, server.arg("cap").toInt() * 10)) {
      app.session.setHwCapDa(app.cfg.hwCapDa);
      msg += "Tope guardado. ";
    } else { ok = false; msg += "Tope inválido (6-48 A). "; }
  }
  if (server.hasArg("appass")) {
    if (config_store::setApPass(app.cfg, server.arg("appass"))) msg += "Contraseña AP guardada (aplica al reiniciar). ";
    else { ok = false; msg += "Contraseña AP inválida (8-63). "; }
  }
  if (server.hasArg("role")) {
    const String r = server.arg("role");
    const uint8_t role = r == "individual" ? config_store::ROLE_INDIVIDUAL
                         : r == "esclavo" ? config_store::ROLE_SLAVE : 0xFF;
    if (role == 0xFF) { ok = false; msg += "Modo inválido. "; }
    else if (app.session.active()) { ok = false; msg += "Hay una sesión activa: no se puede cambiar el modo. "; }
    else if (role != app.cfg.roleNext) {
      config_store::setRole(app.cfg, role);
      msg += String("Modo ") + config_store::roleName(role) + " guardado: REINICIE el equipo para aplicarlo. ";
    }
  }
  // Servidor del modo individual: sitio + clave (host/puerto/TLS/CA vienen de
  // fábrica; los avanzados están en el panel :8080). Usuario MQTT = sitio.
  if (server.hasArg("srvsite") || server.hasArg("srvpass")) {
    master::Settings& st = master::g_settings;
    const String site = server.hasArg("srvsite") ? server.arg("srvsite") : String(st.siteId);
    const String pass = server.arg("srvpass");
    bool okSite = site.length() > 0 && site.length() < sizeof(st.siteId);
    for (size_t i = 0; okSite && i < site.length(); i++) {
      const char ch = site[i];
      okSite = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '-';
    }
    if (!okSite) { ok = false; msg += "Sitio inválido (a-z, 0-9, -). "; }
    else if (pass.length() >= sizeof(st.mqttPass)) { ok = false; msg += "Clave del servidor demasiado larga. "; }
    else {
      strlcpy(st.siteId, site.c_str(), sizeof(st.siteId));
      strlcpy(st.mqttUser, site.c_str(), sizeof(st.mqttUser));
      if (pass.length() > 0) strlcpy(st.mqttPass, pass.c_str(), sizeof(st.mqttPass));
      master::saveSettings();
      msg += appIndividual() ? "Servidor guardado: reiniciando para conectar. " : "Servidor guardado (se usa en modo individual). ";
      if (appIndividual()) appScheduleReboot(1500);
    }
  }
  if (server.hasArg("adminpass")) {
    if (config_store::setAdminPass(app.cfg, server.arg("adminpass"))) msg += "Contraseña admin cambiada. ";
    else { ok = false; msg += "Contraseña admin inválida (8-63). "; }
  }
  if (msg.isEmpty()) msg = "Nada que cambiar";
  server.send(ok ? 200 : 400, "text/plain", msg);
}

void handleReboot() {
  if (!requireAdmin()) return;
  if (app.session.active()) {
    server.send(409, "text/plain", "Hay una sesión activa");
    return;
  }
  server.send(200, "text/plain", "Reiniciando...");
  appScheduleReboot(500);
}

// --- OTA local (/update): multipart, con auth; sin SHA (lo sube un humano
// autenticado en sitio). Se rechaza si hay sesión o vehículo conectado.
bool upAuthorized = false;
bool upOk = false;
String upErr;

void handleUploadChunk() {
  HTTPUpload& up = server.upload();
  switch (up.status) {
    case UPLOAD_FILE_START:
      upOk = false;
      upErr = "";
      upAuthorized = server.authenticate(ADMIN_USER, app.cfg.adminPass.c_str());
      if (!upAuthorized) return;
      if (appBusy() || ota::inProgress()) {
        upAuthorized = false;
        upErr = "Ocupado: sesión activa, vehículo conectado u OTA en curso";
        return;
      }
      app.localUpload = true;
      pilot_hw::safe();
      Serial.printf("[OTA-LOCAL] Recibiendo %s\n", up.filename.c_str());
      if (!Update.begin(UPDATE_SIZE_UNKNOWN)) upErr = Update.errorString();
      return;
    case UPLOAD_FILE_WRITE:
      if (!upAuthorized || !Update.isRunning()) return;
      if (Update.write(up.buf, up.currentSize) != up.currentSize) {
        upErr = Update.errorString();
        Update.abort();
      }
      return;
    case UPLOAD_FILE_END:
      if (!upAuthorized || !Update.isRunning()) return;
      if (Update.end(true)) upOk = true;
      else upErr = Update.errorString();
      return;
    case UPLOAD_FILE_ABORTED:
      if (Update.isRunning()) Update.abort();
      upErr = "Carga abortada";
      return;
  }
}

void handleUploadDone() {
  const bool auth = server.authenticate(ADMIN_USER, app.cfg.adminPass.c_str());
  app.localUpload = false;
  if (!auth) {
    if (Update.isRunning()) Update.abort();
    server.send(401, "text/plain", "No autorizado");
  } else if (upOk) {
    server.sendHeader("Connection", "close");
    server.send(200, "text/plain", "Actualización exitosa. Reiniciando...");
    appScheduleReboot(1000);
  } else {
    server.send(upErr.startsWith("Ocupado") ? 409 : 500, "text/plain",
                upErr.isEmpty() ? String("No se recibió firmware") : upErr);
  }
  upAuthorized = upOk = false;
}

}  // namespace

void begin() {
  server.on("/", HTTP_GET, handleIndex);
  server.on("/setup", HTTP_GET, handleSetupPage);
  server.on("/api", HTTP_GET, handleApi);
  server.on("/setAmp", HTTP_POST, handleSetAmp);
  server.on("/setPower", HTTP_POST, handleSetPower);
  server.on("/setLimit", HTTP_POST, handleSetLimit);
  server.on("/scanWifi", HTTP_GET, handleScanWifi);
  server.on("/setHomeWifi", HTTP_POST, handleSetHomeWifi);
  server.on("/resetWifi", HTTP_POST, handleResetWifi);
  server.on("/setup", HTTP_POST, handleSetup);
  server.on("/reboot", HTTP_POST, handleReboot);
  server.on("/update", HTTP_POST, handleUploadDone, handleUploadChunk);
  server.onNotFound([]() { server.send(404, "text/plain", "No encontrado"); });
  server.begin();
}

void loop() { server.handleClient(); }

}  // namespace web
