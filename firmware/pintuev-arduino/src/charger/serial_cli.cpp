#include "serial_cli.h"

#include "../master/cli.h"

#include <Arduino.h>

#include "app.h"

namespace serial_cli {

namespace {

char line[160];
size_t len = 0;

void help() {
  Serial.println(
      "Comandos:\n"
      "  status                   estado completo (incluye contraseñas para la etiqueta)\n"
      "  setid <1-4>              ID del cargador\n"
      "  setkey <64 hex>          clave LAN (la misma del maestro)\n"
      "  setwifi <ssid> <pass>    red Wi-Fi del sitio (ssid sin espacios)\n"
      "  clearwifi                olvida la red Wi-Fi\n"
      "  setadmin <pass>          contraseña admin del panel web (8-63)\n"
      "  setappass <pass>         contraseña del AP propio (8-63, aplica al reiniciar)\n"
      "  setcap <6-48>            tope de corriente del hardware en A\n"
      "  reboot                   reinicia"
      "\n  setrole esclavo|individual  modo de operación (aplica al reiniciar)"
      "\n  m <comando>              (individual) comando del maestro interno: m status, m setsite <id>, m setmqtt <u> <p>"
      );
}

void exec(char* cmd) {
  char* arg = strchr(cmd, ' ');
  if (arg) {
    *arg++ = '\0';
    while (*arg == ' ') arg++;
  } else {
    arg = cmd + strlen(cmd);
  }

  const bool lanChange = !strcmp(cmd, "setid") || !strcmp(cmd, "setkey");
  if (lanChange && app.session.active()) {
    Serial.println("ERROR: hay una sesión activa");
    return;
  }

  if (!strcmp(cmd, "help") || !strcmp(cmd, "?")) {
    help();
  } else if (!strcmp(cmd, "status")) {
    appPrintStatus();
  } else if (!strcmp(cmd, "setid")) {
    Serial.println(config_store::setChargerId(app.cfg, atol(arg)) ? "OK" : "ERROR: id 1-4");
  } else if (!strcmp(cmd, "setkey")) {
    Serial.println(config_store::setLanKeyHex(app.cfg, arg) ? "OK" : "ERROR: se esperan 64 caracteres hex");
  } else if (!strcmp(cmd, "setwifi")) {
    char* pass = strchr(arg, ' ');
    String ssid, pw;
    if (pass) {
      ssid = String(arg).substring(0, pass - arg);
      pw = String(pass + 1);
    } else {
      ssid = String(arg);
    }
    if (config_store::setWifi(app.cfg, ssid, pw)) {
      Serial.println("OK, conectando...");
      appConnectWifi();
    } else {
      Serial.println("ERROR: uso setwifi <ssid> <pass>");
    }
  } else if (!strcmp(cmd, "clearwifi")) {
    config_store::clearWifi(app.cfg);
    appConnectWifi();
    Serial.println("OK");
  } else if (!strcmp(cmd, "setadmin")) {
    Serial.println(config_store::setAdminPass(app.cfg, String(arg)) ? "OK" : "ERROR: 8-63 caracteres");
  } else if (!strcmp(cmd, "setappass")) {
    Serial.println(config_store::setApPass(app.cfg, String(arg)) ? "OK (aplica al reiniciar)" : "ERROR: 8-63 caracteres");
  } else if (!strcmp(cmd, "setcap")) {
    if (config_store::setHwCapDa(app.cfg, atol(arg) * 10)) {
      app.session.setHwCapDa(app.cfg.hwCapDa);
      Serial.println("OK");
    } else {
      Serial.println("ERROR: 6-48 A");
    }
  } else if (!strcmp(cmd, "setrole")) {
    const uint8_t r = !strcmp(arg, "individual") ? config_store::ROLE_INDIVIDUAL
                      : !strcmp(arg, "esclavo") ? config_store::ROLE_SLAVE : 0xFF;
    if (r == 0xFF) Serial.println("uso: setrole esclavo|individual");
    else if (app.session.active()) Serial.println("ERROR: hay una sesión activa");
    else {
      config_store::setRole(app.cfg, r);
      Serial.printf("OK: modo %s guardado, reiniciando...\n", config_store::roleName(r));
      appScheduleReboot(500);
    }
  } else if (!strcmp(cmd, "m")) {
    if (appIndividual()) master::cliExecute(arg);
    else Serial.println("Solo en modo individual (setrole individual)");
  } else if (!strcmp(cmd, "reboot")) {
    Serial.println("Reiniciando...");
    appScheduleReboot(200);
  } else if (*cmd) {
    Serial.printf("Comando desconocido: %s (help)\n", cmd);
  }
}

}  // namespace

void loop() {
  while (Serial.available()) {
    char c = static_cast<char>(Serial.read());
    if (c == '\r' || c == '\n') {
      if (len == 0) continue;
      line[len] = '\0';
      len = 0;
      exec(line);
    } else if (len < sizeof(line) - 1) {
      line[len++] = c;
    }
  }
}

}  // namespace serial_cli
