// =========================================================================
// Estado compartido de la aplicación (definido en main.cpp) para que web.cpp
// y serial_cli.cpp lean/modifiquen lo mismo sin variables globales sueltas.
// =========================================================================
#pragma once

#include "config.h"
#include "config_store.h"
#include "evse_fsm.h"
#include "lan_link.h"
#include "metering.h"
#include "session.h"

struct App {
  ChargerConfig cfg;
  SessionManager session;
  EvseFsm fsm;
  Metering meter;
  LanLink lan;
  uint32_t history[cfg::HISTORY_LEN] = {};
  bool slaveMode = true;
  bool localUpload = false;  // OTA local (/update) en curso
  uint32_t rebootAtMs = 0;   // 0 = sin reinicio programado
};

extern App app;

// Hay sesión abierta o vehículo conectado (B/C): no se permite OTA ni
// re-provisionar.
bool appBusy();
// Modo individual ACTIVO (fijado al arrancar): el maestro corre en este chip.
inline bool appIndividual() { return app.cfg.role == config_store::ROLE_INDIVIDUAL; }
void appScheduleReboot(uint32_t delayMs);
// Aplica las credenciales STA guardadas (o desconecta si no hay).
void appConnectWifi();
// Texto de estado para la consola serial.
void appPrintStatus();
