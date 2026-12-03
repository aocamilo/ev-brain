// =========================================================================
// PINTU EV — Firmware del CARGADOR (ESP32-S3 EVSE), protocolo LAN v2.
//
// Reescritura de legacy/WALLESCLAVO2 conservando su lógica de hardware
// probada (pines, muestreo de pico CP, histéresis + debounce 30 ms, PWM
// directo 1 kHz/10 bits, handshake B1 100 ms, retardo de relé 100 ms en C).
//
// Modo por hardware en GPIO9 (INPUT_PULLUP):
//   LOW  (a GND) -> wallbox autónomo (panel web local con límites)
//   HIGH (aire)  -> esclavo del maestro por UDP (pintuev_proto v2)
//
// Orden del loop (no bloqueante salvo los 2.5 ms de muestreo CP):
//   selector de modo -> CP/FSM -> medición -> consola/web/LAN -> OTA ->
//   reglas de sesión -> SALIDAS (relé/CP, en cada vuelta) -> persistencia ->
//   telemetría -> rollback -> LED
// =========================================================================
#include <Arduino.h>
#include <WiFi.h>
#include <esp_mac.h>
#include <esp_ota_ops.h>

#include "app.h"
#include "led.h"
#include "ota.h"
#include "pilot_hw.h"
#include "serial_cli.h"
#include "web.h"

using namespace pintuev;

App app;

namespace {

uint32_t lastModeCheckMs = 0;
bool modeCandidate = false;
uint32_t lastTelemetryMs = 0;
bool telemetryNow = false;
uint32_t lastPersistMs = 0;
uint32_t lastPrintMs = 0;
bool cmdSeen = false;  // al menos un CMD válido del maestro en este arranque
String apSsid;

// Modo individual: siempre "esclavo" de su maestro interno (que habla con el
// servidor y abre sesiones al enchufar, o locales si no hay servidor). El
// GPIO9 (wallbox autónomo) solo aplica en modo esclavo.
bool readAutonomousPin() {
  if (appIndividual()) return false;
  return digitalRead(cfg::PIN_SELECTOR_MODO) == LOW;
}

void onCmd(const CmdPayload& c) {
  if (!app.slaveMode) return;  // en autónomo los CMD del maestro se ignoran
  cmdSeen = true;
  app.session.onMasterCmd(c, millis(), app.meter.totalWh());
}

// En modo individual el equipo se actualiza como "central" (lo descarga su
// maestro interno). Una orden de OTA "de cargador" se rechaza para no tener
// dos actualizaciones (y dos lógicas de rollback) sobre el mismo chip.
void onOta(const OtaPayload& p) {
  if (!appIndividual()) {
    ota::onRequest(p, appBusy());
    return;
  }
  OtaStatusPayload s{};
  s.ota_id = p.ota_id;
  s.state = static_cast<uint8_t>(OtaState::FAILED);
  s.error_code = -200;  // en individual, actualizar como "central"
  strncpy(s.version, FW_VERSION, FW_VERSION_LEN - 1);
  app.lan.sendOtaStatus(s);
  Serial.println("[OTA] Rechazada: en modo individual se actualiza como central");
}

bool sendOtaStatus(const OtaStatusPayload& s) { return app.lan.sendOtaStatus(s); }

template <typename T>
T clampTo(double v, double maxV) {
  if (v < 0) v = 0;
  if (v > maxV) v = maxV;
  return static_cast<T>(v + 0.5);
}

void sendTelemetry() {
  const Measurements& m = app.meter.m();
  const SessionManager& s = app.session;
  const double total = app.meter.totalWh();

  TelemetryPayload t{};
  t.state = static_cast<uint8_t>(s.overcurrent() ? EvseState::FAULT : app.fsm.protoState());
  uint8_t f = 0;
  if (m.pzemOk) f |= TF_PZEM_OK;
  if (s.active()) f |= TF_SESSION_ACTIVE;
  if (app.fsm.evConnected()) f |= TF_EV_CONNECTED;
  if (pilot_hw::relayClosed()) f |= TF_RELAY_CLOSED;
  if (s.overcurrent()) f |= TF_OVERCURRENT;
  if (app.slaveMode && s.watchdog()) f |= TF_WATCHDOG;
  if (m.estimated) f |= TF_ESTIMATED;
  t.flags = f;
  t.end_reason = static_cast<uint8_t>(s.lastEnd().reason);
  t.mode = app.slaveMode ? 0 : 1;
  t.pilot_mv = clampTo<uint16_t>(pilot_hw::lastCp() * 1000.0, 65535);
  t.grid_dv = clampTo<uint16_t>(m.voltage * 10.0, 65535);
  t.current_ma = clampTo<uint16_t>(m.current * 1000.0, 65535);
  t.power_w = clampTo<uint16_t>(m.power, 65535);
  t.pf_milli = clampTo<uint16_t>(m.pf * 1000.0, 1000);
  t.applied_current_da = s.appliedCurrentDa();
  t.energy_total_wh = static_cast<uint32_t>(total);
  t.session_id = s.sessionId();
  t.session_energy_wh = s.sessionEnergyWh(total);
  t.session_seconds = s.sessionSeconds();
  // Se siguen reportando hasta que empiece otra sesión (y tras reinicio,
  // desde NVS) para que el maestro no pueda perder el cierre.
  t.last_session_id = s.lastEnd().sessionId;
  t.last_session_energy_wh = s.lastEnd().energyWh;
  t.uptime_s = millis() / 1000;
  strncpy(t.fw_version, FW_VERSION, FW_VERSION_LEN - 1);
  app.lan.sendTelemetry(t);
}

void handleSessionEvents() {
  SessionManager& s = app.session;
  if (s.takeStarted()) {
    Serial.printf("[SESION] Inicio id=%lu (%s)\n", static_cast<unsigned long>(s.sessionId()),
                  s.source() == SessionManager::Source::MASTER ? "maestro" : "local");
    // Solo las sesiones del maestro se pueden retomar tras un reinicio.
    if (s.source() == SessionManager::Source::MASTER) config_store::saveOpenSession(s.sessionId(), s.startTotalWh());
    else config_store::saveOpenSession(0, 0);
    telemetryNow = true;
  }
  if (s.takeEnded()) {
    const auto& e = s.lastEnd();
    Serial.printf("[SESION] Fin id=%lu energía=%lu Wh motivo=%s\n", static_cast<unsigned long>(e.sessionId),
                  static_cast<unsigned long>(e.energyWh), endReasonToString(e.reason));
    config_store::saveTotalWh(app.meter.totalWh());
    lastPersistMs = millis();
    config_store::pushHistory(app.history, e.energyWh);
    config_store::saveLastEnd(e.sessionId, e.energyWh, static_cast<uint8_t>(e.reason));
    config_store::saveOpenSession(0, 0);
    telemetryNow = true;
  }
}

led::Pattern ledPattern() {
  const SessionManager& s = app.session;
  if (s.overcurrent() || app.fsm.state() == CpState::FAULT) return led::Pattern::FAULT;
  if (ota::inProgress() || app.localUpload) return led::Pattern::OTA;
  if (app.slaveMode && !config_store::provisioned(app.cfg)) return led::Pattern::NOT_PROVISIONED;
  if (pilot_hw::relayClosed()) return led::Pattern::CHARGING;
  if (app.slaveMode && s.watchdog() && (s.active() || app.fsm.evConnected())) return led::Pattern::WATCHDOG;
  if (s.active()) return led::Pattern::SESSION_IDLE;
  if (app.fsm.evConnected()) return led::Pattern::EV_CONNECTED;
  if (app.slaveMode && s.watchdog()) return led::Pattern::WATCHDOG;
  return app.slaveMode ? led::Pattern::STANDBY_SLAVE : led::Pattern::STANDBY_AUTO;
}

void printMonitor() {
  const Measurements& m = app.meter.m();
  Serial.printf("[MON] %s | CP %.2fV %s | ses %lu %s%s | %luWh | ofrece %.1fA | rele %s | PZEM %s %.1fV %.2fA %.0fW | wifi %s\n",
                app.slaveMode ? "ESCLAVO" : "AUTONOMO", pilot_hw::lastCp(), app.fsm.name(),
                static_cast<unsigned long>(app.session.sessionId()), app.session.paused() ? "PAUSA " : "",
                app.session.watchdog() && app.slaveMode ? "WDOG" : "",
                static_cast<unsigned long>(app.session.sessionEnergyWh(app.meter.totalWh())),
                app.session.appliedCurrentDa() / 10.0, pilot_hw::relayClosed() ? "CERRADO" : "abierto",
                m.pzemOk ? "OK" : (m.estimated ? "ESTIMADO" : "CAIDO"), m.voltage, m.current, m.power,
                WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "--");
}

}  // namespace

// ---------------------------------------------------------------- helpers app
bool appBusy() { return app.session.active() || app.fsm.evConnected(); }

void appScheduleReboot(uint32_t delayMs) {
  app.rebootAtMs = millis() + delayMs;
  if (app.rebootAtMs == 0) app.rebootAtMs = 1;
}

void appConnectWifi() {
  if (app.cfg.wifiSsid.isEmpty()) {
    WiFi.disconnect(false, true);
    return;
  }
  WiFi.begin(app.cfg.wifiSsid.c_str(), app.cfg.wifiPass.c_str());
}

void appPrintStatus() {
  const esp_partition_t* run = esp_ota_get_running_partition();
  const auto& st = app.lan.stats();
  const auto& e = app.session.lastEnd();
  Serial.println("================ PINTU EV CARGADOR ================");
  Serial.printf("FW %s | particion %s | boot_ctr %u | rollback pendiente: %s\n", FW_VERSION,
                run ? run->label : "?", app.cfg.bootCtr, ota::pendingVerify() ? "SI" : "no");
  Serial.printf("Modo: %s | ID: %u | clave LAN: %s | PROVISIONADO: %s\n",
                appIndividual() ? "INDIVIDUAL (maestro interno)" : (app.slaveMode ? "ESCLAVO" : "AUTONOMO"),
                app.cfg.chargerId, app.cfg.hasKey ? "si" : "NO",
                config_store::provisioned(app.cfg) ? "SI" : "NO");
  Serial.printf("WiFi STA: '%s' -> %s | AP: %s / %s\n", app.cfg.wifiSsid.c_str(),
                WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString().c_str() : "desconectado", apSsid.c_str(),
                app.cfg.apPass.c_str());
  Serial.printf("Admin web: usuario 'admin' / %s\n", app.cfg.adminPass.c_str());
  Serial.printf("Tope hardware: %.1f A | ofrecido: %.1f A\n", app.cfg.hwCapDa / 10.0,
                app.session.appliedCurrentDa() / 10.0);
  Serial.printf("Sesion: %lu activa=%d pausa=%d susp=%d wdog=%d oc=%d | energia %lu Wh | %lu s\n",
                static_cast<unsigned long>(app.session.sessionId()), app.session.active(), app.session.paused(),
                app.session.suspended(), app.session.watchdog(), app.session.overcurrent(),
                static_cast<unsigned long>(app.session.sessionEnergyWh(app.meter.totalWh())),
                static_cast<unsigned long>(app.session.sessionSeconds()));
  Serial.printf("Ultima sesion: %lu, %lu Wh, %s | total equipo %.0f Wh\n", static_cast<unsigned long>(e.sessionId),
                static_cast<unsigned long>(e.energyWh), endReasonToString(e.reason), app.meter.totalWh());
  Serial.printf("LAN rx ok=%lu hmac=%lu replay=%lu malas=%lu ajenas=%lu | tx=%lu fallos=%lu\n",
                static_cast<unsigned long>(st.rxOk), static_cast<unsigned long>(st.rxBadHmac),
                static_cast<unsigned long>(st.rxReplay), static_cast<unsigned long>(st.rxBadFrame),
                static_cast<unsigned long>(st.rxNotForMe), static_cast<unsigned long>(st.tx),
                static_cast<unsigned long>(st.txFail));
  Serial.println("===================================================");
}

#ifdef PINTUEV_COMBINED
#define CHARGER_ENTRY(name) charger_##name
#else
#define CHARGER_ENTRY(name) name
#endif

// ---------------------------------------------------------------------- setup
void CHARGER_ENTRY(setup)() {
  // 1) Salidas seguras ANTES de cualquier otra cosa.
  pilot_hw::begin();

  Serial.begin(115200);
  delay(200);
  Serial.printf("\n[BOOT] PINTU EV cargador FW %s\n", FW_VERSION);

  pinMode(cfg::PIN_SELECTOR_MODO, INPUT_PULLUP);
  delay(5);

  led::begin();

  // 2) Configuración y contadores persistidos. El modo (esclavo / individual /
  //    autónomo por GPIO9) depende del rol guardado: se resuelve después.
  config_store::begin(app.cfg);
  app.slaveMode = !readAutonomousPin();
  modeCandidate = !app.slaveMode;
  Serial.printf("[BOOT] Modo de operación: %s\n", config_store::roleName(app.cfg.role));
  config_store::loadHistory(app.history);
  app.meter.begin(Serial1, cfg::PIN_PZEM_RX, cfg::PIN_PZEM_TX, config_store::loadTotalWh());

  app.session.setHwCapDa(app.cfg.hwCapDa);
  app.session.setLocalCurrentDa(app.cfg.hwCapDa);
  app.session.setNextLocalId(config_store::nextLocalSessionBase());
  {
    SessionManager::EndInfo e;
    uint8_t r = 0;
    config_store::loadLastEnd(e.sessionId, e.energyWh, r);
    e.reason = static_cast<EndReason>(r);
    app.session.setLastEnded(e);
    uint32_t sid = 0;
    double startWh = 0;
    if (config_store::loadOpenSession(sid, startWh)) app.session.setResumable(sid, startWh);
  }
  app.session.setMode(app.slaveMode, millis(), app.meter.totalWh());

  // 3) WiFi AP + STA. Las contraseñas por equipo se generan con la radio ya
  //    encendida (RNG real).
  WiFi.mode(WIFI_AP_STA);
  WiFi.setSleep(false);  // evita latencia en la recepción UDP
  config_store::ensureSecrets(app.cfg);
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);  // desde eFuse: válido aunque el WiFi no haya arrancado
  char ssid[32];
  snprintf(ssid, sizeof(ssid), "PINTUEV-CARGADOR-%02X%02X", mac[4], mac[5]);
  apSsid = ssid;
  WiFi.softAP(apSsid.c_str(), app.cfg.apPass.c_str());
  appConnectWifi();

  app.lan.begin(&app.cfg);
  ota::begin(sendOtaStatus);
  web::begin();

  Serial.println("------------------------------------------------------------");
  Serial.printf("AP: %s  clave: %s\n", apSsid.c_str(), app.cfg.apPass.c_str());
  Serial.printf("Panel: http://192.168.4.1/  admin: %s\n", app.cfg.adminPass.c_str());
  Serial.println("(anotar en la etiqueta del equipo; 'help' para comandos)");
  if (!config_store::provisioned(app.cfg)) {
    Serial.println("AVISO: SIN PROVISIONAR (setid / setkey). En modo esclavo NO cargará.");
  }
  if (ota::pendingVerify()) Serial.println("[OTA] Imagen nueva en verificación (rollback armado)");
  Serial.println("------------------------------------------------------------");
  appPrintStatus();
}

// ----------------------------------------------------------------------- loop
void CHARGER_ENTRY(loop)() {
  const uint32_t now = millis();

  // --- Selector de modo (conmutable en caliente, 2 lecturas iguales) ---
  if (now - lastModeCheckMs >= 200) {
    lastModeCheckMs = now;
    const bool autoPin = readAutonomousPin();
    if (autoPin == modeCandidate && autoPin == app.slaveMode) {
      app.slaveMode = !autoPin;
      app.session.setMode(app.slaveMode, now, app.meter.totalWh());
      Serial.printf("[MODO] Conmutado a %s\n", app.slaveMode ? "ESCLAVO LAN" : "WALLBOX AUTÓNOMO");
    }
    modeCandidate = autoPin;
  }

  // --- Control Pilot ---
  app.fsm.update(pilot_hw::sampleCp(), now);

  // --- Medición ---
  app.meter.loop(now, pilot_hw::relayClosed(), app.session.appliedCurrentDa());

  // --- Entradas ---
  serial_cli::loop();
  web::loop();
  app.lan.poll(onCmd, onOta);
  ota::loop(now);

  // --- Reglas de sesión ---
  const bool inhibit = ota::inProgress() || app.localUpload;
  SessionManager::TickInput in;
  in.nowMs = millis();
  in.slaveMode = app.slaveMode;
  in.provisioned = config_store::provisioned(app.cfg);
  in.inhibit = inhibit;
  in.evConnected = app.fsm.evConnected();
  in.evStandby = app.fsm.state() == CpState::A;
  in.relayClosed = pilot_hw::relayClosed();
  in.totalWh = app.meter.totalWh();
  in.pzemOk = app.meter.m().pzemOk;
  in.measuredA = app.meter.m().current;
  app.session.tick(in);

  // --- SALIDAS DE SEGURIDAD: se recalculan en cada vuelta ---
  {
    const bool offer = app.session.offerEnergy() && !inhibit &&
                       !(app.slaveMode && !config_store::provisioned(app.cfg));
    EvseFsm::Outputs out = app.fsm.computeOutputs(offer, app.session.appliedCurrentDa(), in.nowMs);
    if (!offer) out.relayClosed = false;
    // El relé se abre antes de tocar el PWM y se cierra después.
    if (!out.relayClosed) pilot_hw::setRelay(false);
    pilot_hw::writeDuty(out.duty);
    if (out.relayClosed) pilot_hw::setRelay(true);
  }

  handleSessionEvents();

  // --- Persistencia periódica de la energía total mientras carga ---
  if (pilot_hw::relayClosed() && now - lastPersistMs >= cfg::ENERGY_PERSIST_MS) {
    lastPersistMs = now;
    config_store::saveTotalWh(app.meter.totalWh());
  }

  // --- Telemetría al maestro ---
  if (telemetryNow || now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    telemetryNow = false;
    lastTelemetryMs = now;
    sendTelemetry();
  }

  // --- Salud de la imagen (rollback) ---
  // En modo individual decide el maestro interno (imagen válida = MQTT conectado).
  if (!appIndividual()) {
    const bool masterNotRequired = !app.slaveMode || !config_store::provisioned(app.cfg);
    const bool healthy = cmdSeen || (masterNotRequired && now >= cfg::HEALTHY_AUTONOMOUS_MS);
    ota::rollbackLoop(now, healthy);
  }

  led::show(ledPattern(), now);

  if (now - lastPrintMs >= 5000) {
    lastPrintMs = now;
    printMonitor();
  }

  if (app.rebootAtMs && static_cast<int32_t>(now - app.rebootAtMs) >= 0) {
    pilot_hw::safe();
    config_store::saveTotalWh(app.meter.totalWh());
    delay(50);
    ESP.restart();
  }
}
