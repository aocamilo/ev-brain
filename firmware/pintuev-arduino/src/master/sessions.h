// =========================================================================
// Sesiones de carga (autorizaciones) y reparto de carga.
//
// Una sesión nace de un auth/response authorized=true del servidor (o de un
// inicio local en "modo local/pruebas"), y muere con exactamente UN evento
// "finished" en central/sessions/events. Ver README-master.md, sección
// "Ciclo de vida de una sesión".
// =========================================================================
#pragma once

#include <Arduino.h>
#include <ArduinoJson.h>

#include "pintuev_proto.h"
#include "storage.h"

namespace master {

struct Session {
  SessionPhase phase;
  SessionOrigin origin;
  uint32_t id;
  uint32_t maxCurrentMa;   // otorgado por el servidor
  uint32_t quotaWh;
  uint32_t order;          // FIFO del reparto
  uint32_t lastEnergyWh;   // último session_energy_wh reportado
  uint32_t lastSeconds;    // último session_seconds reportado
  bool started;            // ya se vio C dentro de la sesión
  bool evSeen;             // el EV se conectó (B/C) al menos una vez
  bool pausedForBudget;    // recibió 0 por falta de presupuesto
  uint32_t createdMs;      // creación o restauración tras reinicio
  uint32_t startedMs;      // primer C (0 = nunca)
  uint32_t stopMs;         // inicio de STOPPING
  uint16_t offeredDa;      // corriente ofrecida en el CMD (0 = pausa)
};

struct HistoryEntry {
  uint8_t chargerId;
  uint32_t sessionId;
  uint32_t energyWh;
  uint32_t seconds;
  char reason[20];
  SessionOrigin origin;
};

extern Session g_sessions[pintuev::MAX_CHARGERS + 1];

void sessionsBegin();
void sessionsLoop();

// Llamado por lan.cpp por cada telemetría válida. `prev` es nullptr si es la
// primera telemetría de ese cargador desde el arranque del maestro.
void sessionsOnTelemetry(uint8_t id, const pintuev::TelemetryPayload* prev, const pintuev::TelemetryPayload& now);
void sessionsBuildCmd(uint8_t id, pintuev::CmdPayload& out);

// Mensajes MQTT entrantes
void sessionsOnSiteConfig(JsonDocument& doc);
void sessionsOnAuthResponse(JsonDocument& doc);
void sessionsOnServerStop(JsonDocument& doc);
void sessionsOnUplinkConnected();
void sessionsOnPublishAck(uint16_t packetId);

// Control local (web / serial)
bool sessionsLocalAllowed();
bool sessionsLocalStart(uint8_t id, float amps, String& err);
bool sessionsLocalStop(uint8_t id, String& err);

// Consultas
uint32_t sessionsBudgetMa();          // presupuesto EV vigente (mA), recalculado en cada reparto
const char* sessionsBudgetSource();   // servidor | medidor_acometida | fallback_medidor_caido | ...
bool sessionsGridLimited();           // el medidor está recortando por debajo del tope administrativo
bool sessionsStartedWithin(uint32_t windowMs);
uint8_t sessionsActiveCount();
uint8_t sessionsHistoryCount();
const HistoryEntry& sessionsHistoryAt(uint8_t i);  // 0 = más reciente
uint8_t sessionsPendingFinishedCount();

}  // namespace master
