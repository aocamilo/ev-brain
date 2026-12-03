// =========================================================================
// Enlace LAN UDP con el maestro usando SOLO pintuev_proto (v2, HMAC +
// anti-replay). Escucha en UDP_PORT_TO_CHARGER y emite por broadcast de la
// subred hacia UDP_PORT_TO_MASTER.
// =========================================================================
#pragma once

#include <Arduino.h>

#include "config_store.h"
#include "pintuev_proto.h"

class LanLink {
 public:
  using CmdHandler = void (*)(const pintuev::CmdPayload&);
  using OtaHandler = void (*)(const pintuev::OtaPayload&);

  void begin(const ChargerConfig* cfg);
  // Procesa los datagramas pendientes (acotado por vuelta). Solo entrega
  // tramas con HMAC válido, src = maestro, dst = este cargador y
  // (boot_ctr, seq) estrictamente creciente.
  void poll(CmdHandler onCmd, OtaHandler onOta);
  bool sendTelemetry(const pintuev::TelemetryPayload& t);
  bool sendOtaStatus(const pintuev::OtaStatusPayload& s);

  struct Stats {
    uint32_t rxOk, rxBadFrame, rxBadHmac, rxReplay, rxNotForMe, tx, txFail;
  };
  const Stats& stats() const { return stats_; }

 private:
  bool send(pintuev::MsgType type, const void* payload, uint16_t len);

  const ChargerConfig* cfg_ = nullptr;
  pintuev::ReplayGuard replay_;
  uint32_t seq_ = 0;
  bool started_ = false;
  bool internal_ = false;  // modo individual: enlace en memoria con el maestro del mismo chip
  Stats stats_ = {};
};
