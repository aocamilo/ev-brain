#include "session.h"

#include "config.h"

using pintuev::EndReason;

void SessionManager::setResumable(uint32_t sessionId, double startTotalWh) {
  resumableId_ = sessionId;
  resumableStartWh_ = startTotalWh;
}

void SessionManager::start(Source src, uint32_t id, double startTotalWh) {
  active_ = true;
  source_ = src;
  sessionId_ = id;
  startTotalWh_ = startTotalWh;
  chargeMs_ = 0;
  evSeen_ = false;
  suspended_ = false;
  paused_ = false;
  ocLatched_ = false;  // la falla de sobrecorriente se libera SOLO con sesión nueva
  ocOver_ = false;
  startedEvt_ = true;
}

void SessionManager::end(EndReason r, double totalWh) {
  if (!active_) return;
  lastEnd_.sessionId = sessionId_;
  lastEnd_.energyWh = sessionEnergyWh(totalWh);
  lastEnd_.reason = r;
  lastEndedId_ = sessionId_;
  active_ = false;
  source_ = Source::NONE;
  suspended_ = false;
  paused_ = false;
  quotaWh_ = 0;
  cmdCurrentDa_ = 0;
  endedEvt_ = true;
}

// Sesión abierta antes de un reinicio que ya no va a continuar: se reporta
// como terminada para que el maestro no la pierda.
void SessionManager::dropResumable(EndReason r, double totalWh) {
  if (resumableId_ == 0) return;
  double d = totalWh - resumableStartWh_;
  lastEnd_.sessionId = resumableId_;
  lastEnd_.energyWh = d > 0 ? static_cast<uint32_t>(d) : 0;
  lastEnd_.reason = r;
  lastEndedId_ = resumableId_;
  resumableId_ = 0;
  endedEvt_ = true;
}

uint32_t SessionManager::sessionEnergyWh(double totalWh) const {
  if (!active_) return 0;
  double d = totalWh - startTotalWh_;
  return d > 0 ? static_cast<uint32_t>(d) : 0;
}

uint16_t SessionManager::requestedCurrentDa() const {
  switch (source_) {
    case Source::MASTER: return cmdCurrentDa_;
    case Source::LOCAL:  return localCurrentDa_;
    default:             return 0;
  }
}

void SessionManager::onMasterCmd(const pintuev::CmdPayload& c, uint32_t nowMs, double totalWh) {
  masterSeen_ = true;
  lastCmdMs_ = nowMs;
  watchdog_ = false;
  if (!slave_) return;

  const bool auth = c.authorize != 0 && c.session_id != 0;

  if (active_ && source_ == Source::MASTER) {
    if (auth && c.session_id == sessionId_) {
      // Estado deseado idempotente: actualiza límites y, si estaba en corte
      // por watchdog dentro de la ventana, reanuda con el mismo contador.
      cmdCurrentDa_ = c.max_current_da;
      quotaWh_ = c.quota_wh;
      suspended_ = false;
      return;
    }
    end(EndReason::USER_STOPPED, totalWh);
  }

  if (resumableId_ != 0 && !(auth && c.session_id == resumableId_)) {
    dropResumable(EndReason::FAULT, totalWh);  // reinicio a media sesión
  }

  if (!auth) return;
  // Sesión ya terminada (cuota, desconexión, sobrecorriente, ...): no se
  // reabre aunque el maestro siga mandando authorize=1 con el mismo id.
  if (c.session_id == lastEndedId_) return;

  double startWh = totalWh;
  if (c.session_id == resumableId_ && resumableStartWh_ <= totalWh) startWh = resumableStartWh_;
  resumableId_ = 0;
  start(Source::MASTER, c.session_id, startWh);
  cmdCurrentDa_ = c.max_current_da;
  quotaWh_ = c.quota_wh;
}

void SessionManager::setMode(bool slave, uint32_t nowMs, double totalWh) {
  (void)nowMs;
  if (modeSet_ && slave == slave_) return;
  if (active_) end(EndReason::USER_STOPPED, totalWh);
  if (!slave) dropResumable(EndReason::FAULT, totalWh);
  slave_ = slave;
  modeSet_ = true;
  // Autónomo = "plug and charge" como el legacy: queda armado al arrancar.
  armed_ = !slave;
  suspended_ = false;
  paused_ = false;
}

void SessionManager::localArm(bool on, double totalWh) {
  if (slave_) return;
  if (on) {
    armed_ = true;
    ocLatched_ = false;  // reconocimiento explícito del usuario
  } else {
    armed_ = false;
    if (active_) end(EndReason::USER_STOPPED, totalWh);
  }
}

void SessionManager::evaluateOvercurrent(const TickInput& in) {
  if (!in.pzemOk) {  // con mediciones estimadas no se puede juzgar
    ocOver_ = false;
    return;
  }
  bool trip = false;
  if (in.measuredA > cfg::OC_ABS_LIMIT_A) {
    trip = true;  // tope absoluto: inmediato
  } else if (in.relayClosed) {
    float limitA = (ocRefDa_ / 10.0f) * cfg::OC_REL_FACTOR + cfg::OC_REL_MARGIN_A;
    if (in.measuredA > limitA) {
      if (!ocOver_) {
        ocOver_ = true;
        ocOverSinceMs_ = in.nowMs;
      } else if (in.nowMs - ocOverSinceMs_ > cfg::OC_SUSTAIN_MS) {
        trip = true;
      }
    } else {
      ocOver_ = false;
    }
  } else {
    ocOver_ = false;
  }
  if (trip) {
    ocLatched_ = true;
    ocOver_ = false;
    armed_ = false;
    end(EndReason::OVERCURRENT, in.totalWh);
  }
}

void SessionManager::tick(const TickInput& in) {
  const uint32_t dt = lastTickMs_ ? in.nowMs - lastTickMs_ : 0;
  lastTickMs_ = in.nowMs;

  // --- Watchdog del maestro (solo esclavo) ---
  if (slave_) {
    watchdog_ = !masterSeen_ || (in.nowMs - lastCmdMs_ > pintuev::CHARGER_WATCHDOG_MS);
    if (active_ && source_ == Source::MASTER) {
      if (watchdog_ && !suspended_) {
        suspended_ = true;
        suspendedSinceMs_ = in.nowMs;
      }
      if (suspended_ && in.nowMs - suspendedSinceMs_ >= pintuev::SESSION_RESUME_WINDOW_MS) {
        end(EndReason::MASTER_LOST, in.totalWh);
      }
    }
    if (resumableId_ != 0 && in.nowMs >= pintuev::SESSION_RESUME_WINDOW_MS) {
      dropResumable(EndReason::MASTER_LOST, in.totalWh);
    }
  } else {
    watchdog_ = false;
  }

  // --- Autónomo: armado + vehículo conectado => sesión local nueva ---
  if (!slave_ && armed_ && !active_ && !ocLatched_ && in.evConnected) {
    start(Source::LOCAL, nextLocalId_++, in.totalWh);
    if (nextLocalId_ == 0) nextLocalId_ = 1;
  }

  // --- Reglas de fin ---
  if (active_) {
    if (in.evConnected) evSeen_ = true;
    if (evSeen_ && in.evStandby) end(EndReason::UNPLUGGED, in.totalWh);
  }
  if (active_ && in.relayClosed) chargeMs_ += dt;
  if (active_) {
    const double wh = in.totalWh - startTotalWh_;
    if (source_ == Source::MASTER) {
      if (quotaWh_ > 0 && wh >= quotaWh_) end(EndReason::QUOTA_REACHED, in.totalWh);
    } else if (source_ == Source::LOCAL) {
      const bool kwhHit = localLimitWh_ > 0 && wh >= localLimitWh_;
      const bool timeHit = localLimitS_ > 0 && chargeMs_ / 1000 >= localLimitS_;
      if (kwhHit || timeHit) {
        end(EndReason::QUOTA_REACHED, in.totalWh);
        armed_ = false;  // como el legacy: el límite deja el equipo detenido
      }
    }
  }
  evaluateOvercurrent(in);

  // --- Salidas ---
  paused_ = active_ && source_ == Source::MASTER && cmdCurrentDa_ < cfg::MIN_CURRENT_DA;
  bool offer = active_ && !ocLatched_ && !in.inhibit && !paused_;
  if (source_ == Source::MASTER) offer = offer && slave_ && in.provisioned && !suspended_ && !watchdog_;
  if (source_ == Source::LOCAL) offer = offer && !slave_;

  uint16_t cur = requestedCurrentDa();
  if (cur > hwCapDa_) cur = hwCapDa_;
  if (cur > cfg::MAX_CURRENT_DA) cur = cfg::MAX_CURRENT_DA;
  if (cur < cfg::MIN_CURRENT_DA) offer = false;
  offer_ = offer;
  applied_ = offer ? cur : 0;

  // Referencia de sobrecorriente: si la corriente ofrecida BAJA se mantiene
  // la anterior OC_REF_HOLD_MS (el EV tiene hasta 5 s para obedecer).
  if (applied_ >= ocRefDa_) {
    ocRefDa_ = applied_;
    ocRefMs_ = in.nowMs;
  } else if (in.nowMs - ocRefMs_ >= cfg::OC_REF_HOLD_MS) {
    ocRefDa_ = applied_;
  }
}
