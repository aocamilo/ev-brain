// =========================================================================
// Bus LAN con los cargadores: UDP, tramas v2 de pintuev_proto (HMAC +
// anti-replay). Mantiene el registro de cargadores (última telemetría, IP,
// online/offline) y envía el CMD (estado deseado) a cada uno cada
// CMD_INTERVAL_MS.
// =========================================================================
#pragma once

#include <Arduino.h>
#include <IPAddress.h>

#include "pintuev_proto.h"

namespace master {

struct ChargerInfo {
  bool seen;                         // recibimos al menos una telemetría válida desde el arranque
  uint32_t lastSeenMs;
  IPAddress ip;                      // IP de origen del último paquete válido
  pintuev::TelemetryPayload tel;     // última telemetría
  // Base del delta de energía de telemetry/batch.
  bool batchBaseValid;
  uint32_t batchBaseWh;
  // Diagnóstico
  uint32_t rxFrames;
  uint32_t replayRejects;
  uint32_t hmacRejects;
};

// Índice 1..MAX_CHARGERS (el 0 no se usa).
extern ChargerInfo g_chargers[pintuev::MAX_CHARGERS + 1];

void lanBegin();
void lanLoop();
bool chargerOnline(uint8_t id);
bool validChargerId(int id);

// Envía una trama OTA a un cargador (unicast si su IP es conocida).
void lanSendOta(uint8_t id, const pintuev::OtaPayload& p);

}  // namespace master
