#include "cli.h"

#include "grid.h"

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiManager.h>

#include "app_config.h"
#include "lan.h"
#include "ota.h"
#include "sessions.h"
#include "storage.h"
#include "uplink.h"
#include "util.h"

namespace master {

using namespace pintuev;

namespace {

char s_line[160];
size_t s_len = 0;

void cmdSetPass(const char* p) {
  if (strlen(p) < 8 || strlen(p) >= sizeof(g_settings.adminPass)) {
    Serial.println("La clave debe tener entre 8 y 32 caracteres");
    return;
  }
  strlcpy(g_settings.adminPass, p, sizeof(g_settings.adminPass));
  g_settings.adminPassIsDefault = false;
  saveSettings();
  Serial.println("Clave admin actualizada");
}

void cmdSetSite(const char* s) {
  if (!*s || strlen(s) >= sizeof(g_settings.siteId) || strpbrk(s, "/+# ")) {
    Serial.println("mqtt_site_id inválido");
    return;
  }
  strlcpy(g_settings.siteId, s, sizeof(g_settings.siteId));
  saveSettings();
  Serial.printf("mqtt_site_id=%s (reiniciando)\n", s);
  scheduleRestart(500);
}

void cmdSetBroker(char* args) {
  char* host = strtok(args, " ");
  char* port = strtok(nullptr, " ");
  if (!host || strlen(host) >= sizeof(g_settings.mqttHost)) {
    Serial.println("Uso: setbroker <host> <port>   (host '-' = borrar)");
    return;
  }
  if (strcmp(host, "-") == 0) host[0] = '\0';
  strlcpy(g_settings.mqttHost, host, sizeof(g_settings.mqttHost));
  long p = port ? atol(port) : 1883;
  g_settings.mqttPort = (p > 0 && p < 65536) ? (uint16_t)p : 1883;
  saveSettings();
  Serial.printf("Broker=%s:%u (reiniciando)\n", g_settings.mqttHost, g_settings.mqttPort);
  scheduleRestart(500);
}

// setmqtt <usuario> <clave>: credenciales del broker sin abrir el panel web.
void cmdSetMqtt(char* args) {
  char* pass = strchr(args, ' ');
  if (!*args || !pass) {
    Serial.println("uso: setmqtt <usuario> <clave>");
    return;
  }
  *pass++ = '\0';
  while (*pass == ' ') pass++;
  if (strlen(args) >= sizeof(g_settings.mqttUser) || !*pass || strlen(pass) >= sizeof(g_settings.mqttPass)) {
    Serial.println("ERROR: usuario o clave inválidos");
    return;
  }
  strlcpy(g_settings.mqttUser, args, sizeof(g_settings.mqttUser));
  strlcpy(g_settings.mqttPass, pass, sizeof(g_settings.mqttPass));
  saveSettings();
  Serial.println("OK, reiniciando para conectar");
  scheduleRestart(500);
}

void executeImpl(char* line) {
  while (*line == ' ') line++;
  char* args = strchr(line, ' ');
  if (args) {
    *args++ = '\0';
    while (*args == ' ') args++;
  } else {
    args = line + strlen(line);
  }
  if (strcmp(line, "status") == 0) printStatus();
  else if (strcmp(line, "setpass") == 0) cmdSetPass(args);
  else if (strcmp(line, "setsite") == 0) cmdSetSite(args);
  else if (strcmp(line, "setbroker") == 0) cmdSetBroker(args);
  else if (strcmp(line, "setmqtt") == 0) cmdSetMqtt(args);
  else if (strcmp(line, "grid") == 0) {
    const int n = atoi(args);
    if (*args && (n == 0 || n == 2 || n == 3)) gridSetLines((uint8_t)n);
    else Serial.println("uso: grid <0|2|3>  (0 = sin medidor, 2 = monofasico L1+L2, 3 = trifasico)");
  } else if (strcmp(line, "showkey") == 0) {
    char k[2 * LAN_KEY_SIZE + 1];
    lanKeyHex(k);
    Serial.printf("lan_key=%s\n", k);
  } else if (strcmp(line, "factoryreset") == 0) {
    Serial.println("Borrando NVS de la app (incluye lan_key) y WiFi...");
    factoryResetStorage();
    WiFiManager wm;
    wm.resetSettings();
    scheduleRestart(500);
  } else if (*line) {
    Serial.println("Comandos: status | setpass <p> | setsite <id> | setbroker <host> <port> | setmqtt <user> <pass> | grid <0|2|3> | showkey | factoryreset");
  }
}

}  // namespace

void cliExecute(char* line) { executeImpl(line); }

void printStatus() {
  Serial.printf("=== PINTU EV maestro FW %s, uptime %lus, boot_ctr %u ===\n", FW_VERSION,
                (unsigned long)(millis() / 1000), g_bootCtr);
  Serial.printf("WiFi: %s IP %s | MQTT: %s %s:%u%s sitio=%s\n", WiFi.isConnected() ? "OK" : "NO",
                WiFi.localIP().toString().c_str(), uplinkStateText(), g_settings.mqttHost, g_settings.mqttPort,
                g_settings.mqttTls ? " TLS" : "", g_settings.siteId);
  Serial.printf("auto_request_on_plug=%d modo_local=%d presupuesto=%lu mA OTA=%s finished_pend=%u heap=%lu\n",
                g_settings.autoRequestOnPlug, g_settings.localMode, (unsigned long)sessionsBudgetMa(),
                otaCentralStateText(), sessionsPendingFinishedCount(), (unsigned long)ESP.getFreeHeap());
  if (gridEnabled()) {
    GridSnapshot g;
    gridSnapshot(g);
    Serial.printf("Acometida %s (%s): %.0f W, %.0f VA | presupuesto %s%s\n", gridModeText(g.lines),
                  g.fresh ? "ok" : "SIN LECTURA", g.totalW, g.totalVa, sessionsBudgetSource(),
                  sessionsGridLimited() ? " (recortando)" : "");
    for (uint8_t k = 0; k < g.lines; k++) {
      Serial.printf("  L%u %s %.1fV %.2fA %.0fW fp %.2f %.1fHz\n", k + 1, g.l[k].ok ? "ok " : "ERR", g.l[k].v,
                    g.l[k].i, g.l[k].w, g.l[k].pf, g.l[k].hz);
    }
  }
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    const ChargerInfo& c = g_chargers[id];
    const Session& s = g_sessions[id];
    Serial.printf(" #%u %-7s %-9s %5.1fA ip=%s fw=%s ses=%lu fase=%u ofrecido=%.1fA E=%luWh rej=%lu/%lu\n", id,
                  chargerOnline(id) ? "online" : "offline", evseStateToString(static_cast<EvseState>(c.tel.state)),
                  c.tel.current_ma / 1000.0f, c.seen ? c.ip.toString().c_str() : "-", c.tel.fw_version,
                  (unsigned long)s.id, (unsigned)s.phase, s.offeredDa / 10.0f, (unsigned long)s.lastEnergyWh,
                  (unsigned long)c.hmacRejects, (unsigned long)c.replayRejects);
  }
}

void cliLoop() {
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\r') continue;
    if (ch == '\n') {
      s_line[s_len] = '\0';
      executeImpl(s_line);
      s_len = 0;
    } else if (s_len < sizeof(s_line) - 1) {
      s_line[s_len++] = ch;
    }
  }
}

}  // namespace master
