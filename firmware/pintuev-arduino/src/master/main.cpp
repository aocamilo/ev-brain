// =========================================================================
// PINTU EV — firmware del MAESTRO / CENTRAL (ESP32-S3, Arduino core 3.3).
//
// Reemplaza a legacy/MAESTROS31: mismo rol (WiFiManager, mDNS, panel web,
// UDP con los cargadores) pero con el protocolo LAN v2 autenticado
// (lib/pintuev_proto) y el contrato MQTT del servidor (docs/20-protocolo-mqtt.md).
// Ver README-master.md.
//
// El loop es no bloqueante: el CMD a cada cargador debe salir cada
// CMD_INTERVAL_MS (250 ms) o los cargadores cortan por watchdog a los 3 s.
// Lo que puede bloquear (connect MQTT/TLS, descarga OTA) corre en tareas aparte.
// =========================================================================
#include <Arduino.h>
#include <ESPmDNS.h>
#include <NetBIOS.h>
#include <WiFi.h>
#include <WiFiManager.h>
#include <time.h>

#include "app_config.h"
#include "cli.h"
#include "grid.h"
#include "lan.h"
#include "ota.h"
#include "reports.h"
#include "sessions.h"
#include "storage.h"
#include "uplink.h"
#include "util.h"
#include "web.h"

using namespace master;

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\n[SYS] PINTU EV maestro FW %s\n", FW_VERSION);
  otaBegin();  // detecta imagen OTA pendiente de verificación

  WiFi.mode(WIFI_STA);  // RF encendida antes de generar claves (RNG real)
  WiFi.setHostname(HOSTNAME);
  WiFi.setSleep(false);
  storageBegin();

  char key[2 * pintuev::LAN_KEY_SIZE + 1];
  lanKeyHex(key);
  if (g_lanKeyGeneratedNow) Serial.println("[SYS] lan_key NUEVA generada (provisionarla en los cargadores)");
  Serial.printf("[SYS] lan_key=%s\n", key);
  if (g_settings.adminPassIsDefault) {
    // Se imprime en cada arranque mientras siga siendo la de fábrica.
    Serial.printf("[SYS] Web: usuario '%s', clave por defecto '%s' (cámbiela)\n", WEB_USER, g_settings.adminPass);
  }

  sessionsBegin();
  gridBegin();  // medidor de acometida (tarea propia; no hace nada si grid_lines = 0)

  // Portal WiFiManager protegido con la clave admin (WPA2 exige >= 8 caracteres).
  WiFiManager wm;
  wm.setConnectTimeout(20);
  wm.setConfigPortalTimeout(WIFI_PORTAL_TIMEOUT_S);
  const char* apPass = strlen(g_settings.adminPass) >= 8 ? g_settings.adminPass : nullptr;
  if (!wm.autoConnect(AP_NAME, apPass)) {
    Serial.println("[SYS] Sin WiFi tras el portal, reiniciando");
    ESP.restart();
  }
  WiFi.setAutoReconnect(true);
  Serial.printf("[SYS] WiFi OK, IP %s\n", WiFi.localIP().toString().c_str());

  if (MDNS.begin(MDNS_NAME)) MDNS.addService("http", "tcp", 80);
  NBNS.begin(MDNS_NAME);
  configTime(0, 0, "pool.ntp.org", "time.google.com");  // UTC para timestamps ISO

  lanBegin();
  uplinkBegin();
  webBegin();
  // Watchdog de tarea sobre loop() (CONFIG_ESP_TASK_WDT_TIMEOUT_S = 5 s): si
  // el loop se cuelga, el chip reinicia y las sesiones se reanudan desde NVS.
  enableLoopWDT();
  Serial.println("[SYS] Listo. Escriba 'status' para ver el estado.");
}

void loop() {
  lanLoop();       // RX telemetría + CMD cada 250 ms
  sessionsLoop();  // timeouts, reparto de carga, auth/request, outbox finished
  uplinkLoop();    // MQTT: (re)conexión con backoff, despacho de mensajes
  reportsLoop();   // telemetry/batch, detail, inventory
  otaLoop();
  webLoop();
  cliLoop();
  restartLoop();
  delay(1);  // cede CPU a la tarea IDLE / WiFi
}
