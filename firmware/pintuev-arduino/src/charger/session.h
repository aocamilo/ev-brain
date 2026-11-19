// =========================================================================
// Reglas de sesión de carga (lógica PURA, sin hardware ni NVS).
//
// Diferencia clave con WALLESCLAVO2: la sesión nace de la AUTORIZACIÓN
// (CMD authorize=1 con session_id nuevo, o "iniciar" local), NO de entrar en
// estado C. Las pausas C->B->C con el mismo session_id no reinician la
// energía ni cierran la sesión.
//
// Fin de sesión (EndReason):
//   USER_STOPPED  CMD authorize=0, session_id=0 o session_id distinto / stop local
//   UNPLUGGED     vuelve a estado A tras haber estado en B/C dentro de la sesión
//   QUOTA_REACHED energía >= quota_wh (o límite local kWh/horas en autónomo)
//   OVERCURRENT   sobrecorriente relativa sostenida o absoluta (queda enclavada)
//   MASTER_LOST   watchdog: venció SESSION_RESUME_WINDOW_MS sin CMD válido
// Una sesión terminada NUNCA se reanuda con el mismo session_id: hay que
// esperar uno nuevo.
// =========================================================================
#pragma once

#include <stdint.h>

#include "pintuev_proto.h"

class SessionManager {
 public:
  enum class Source : uint8_t { NONE, MASTER, LOCAL };

  struct TickInput {
    uint32_t nowMs;
    bool slaveMode;
    bool provisioned;   // id + lan_key válidos (requisito para modo esclavo)
    bool inhibit;       // p.ej. OTA en curso: nunca ofrecer energía
    bool evConnected;   // estado B o C
    bool evStandby;     // estado A
    bool relayClosed;   // salida aplicada en la vuelta anterior
    double totalWh;     // contador acumulado del equipo
    bool pzemOk;
    float measuredA;
  };

  struct EndInfo {
    uint32_t sessionId = 0;
    uint32_t energyWh = 0;
    pintuev::EndReason reason = pintuev::EndReason::NONE;
  };

  // --- Configuración ---
  void setHwCapDa(uint16_t capDa) { hwCapDa_ = capDa; }
  // Sesión que estaba abierta antes de un reinicio (NVS): si el maestro
  // vuelve con el mismo session_id se continúa el mismo contador de energía.
  void setResumable(uint32_t sessionId, double startTotalWh);
  // Última sesión terminada (NVS), para seguir reportándola tras reinicio.
  void setLastEnded(const EndInfo& e) { lastEnd_ = e; }

  // --- Modo esclavo ---
  void onMasterCmd(const pintuev::CmdPayload& c, uint32_t nowMs, double totalWh);

  // --- Modo autónomo (wallbox) ---
  void setMode(bool slave, uint32_t nowMs, double totalWh);  // conmutación GPIO9
  void localArm(bool on, double totalWh);   // botón iniciar/detener
  void setLocalCurrentDa(uint16_t da) { localCurrentDa_ = da; }
  void setLocalLimits(uint32_t limitWh, uint32_t limitSeconds) {
    localLimitWh_ = limitWh;
    localLimitS_ = limitSeconds;
  }
  void setNextLocalId(uint32_t id) { nextLocalId_ = id ? id : 1; }

  // --- Evaluación periódica (cada vuelta del loop) ---
  void tick(const TickInput& in);

  // --- Salidas ---
  bool offerEnergy() const { return offer_; }
  uint16_t appliedCurrentDa() const { return applied_; }
  bool active() const { return active_; }
  bool armed() const { return armed_; }
  bool paused() const { return paused_; }
  bool watchdog() const { return watchdog_; }
  bool suspended() const { return suspended_; }
  bool overcurrent() const { return ocLatched_; }
  bool masterSeen() const { return masterSeen_; }
  Source source() const { return source_; }
  uint32_t sessionId() const { return active_ ? sessionId_ : 0; }
  uint32_t sessionEnergyWh(double totalWh) const;
  uint32_t sessionSeconds() const { return active_ ? static_cast<uint32_t>(chargeMs_ / 1000) : 0; }
  uint16_t requestedCurrentDa() const;
  uint32_t quotaWh() const { return quotaWh_; }
  uint32_t localLimitWh() const { return localLimitWh_; }
  uint32_t localLimitSeconds() const { return localLimitS_; }
  uint16_t localCurrentDa() const { return localCurrentDa_; }
  const EndInfo& lastEnd() const { return lastEnd_; }
  uint32_t lastEndedId() const { return lastEndedId_; }

  // Eventos de un solo disparo para que main persista / notifique.
  bool takeStarted() { bool b = startedEvt_; startedEvt_ = false; return b; }
  bool takeEnded() { bool b = endedEvt_; endedEvt_ = false; return b; }
  double startTotalWh() const { return startTotalWh_; }

 private:
  void start(Source src, uint32_t id, double startTotalWh);
  void dropResumable(pintuev::EndReason r, double totalWh);
  void end(pintuev::EndReason r, double totalWh);
  void evaluateOvercurrent(const TickInput& in);

  uint16_t hwCapDa_ = 320;

  // Sesión
  bool active_ = false;
  Source source_ = Source::NONE;
  uint32_t sessionId_ = 0;
  double startTotalWh_ = 0;
  uint64_t chargeMs_ = 0;
  bool evSeen_ = false;
  uint32_t lastEndedId_ = 0;
  EndInfo lastEnd_;
  uint32_t resumableId_ = 0;
  double resumableStartWh_ = 0;

  // Maestro
  bool masterSeen_ = false;
  uint32_t lastCmdMs_ = 0;
  uint16_t cmdCurrentDa_ = 0;
  uint32_t quotaWh_ = 0;
  bool watchdog_ = true;
  bool suspended_ = false;
  uint32_t suspendedSinceMs_ = 0;
  bool paused_ = false;

  // Local
  bool slave_ = true;
  bool modeSet_ = false;
  bool armed_ = false;
  uint16_t localCurrentDa_ = 320;
  uint32_t localLimitWh_ = 0;
  uint32_t localLimitS_ = 0;
  uint32_t nextLocalId_ = 1;

  // Sobrecorriente
  bool ocLatched_ = false;
  bool ocOver_ = false;
  uint32_t ocOverSinceMs_ = 0;
  uint16_t ocRefDa_ = 0;
  uint32_t ocRefMs_ = 0;

  // Salidas
  bool offer_ = false;
  uint16_t applied_ = 0;
  uint32_t lastTickMs_ = 0;
  bool startedEvt_ = false;
  bool endedEvt_ = false;
};
