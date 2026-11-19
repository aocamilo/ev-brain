#include "evse_fsm.h"

#include "config.h"

uint16_t dutyForCurrentDa(uint16_t currentDa) {
  if (currentDa < cfg::MIN_CURRENT_DA) currentDa = cfg::MIN_CURRENT_DA;
  if (currentDa > cfg::MAX_CURRENT_DA) currentDa = cfg::MAX_CURRENT_DA;
  // duty% = A / 0.6  =>  duty10 = (dA/10) / 0.6 / 100 * 1023 = dA * 1023 / 600
  uint32_t duty = (static_cast<uint32_t>(currentDa) * cfg::PWM_MAX + 300) / 600;
  if (duty >= cfg::PWM_MAX) duty = cfg::PWM_MAX - 1;  // nunca 100% (sería "sin PWM")
  return static_cast<uint16_t>(duty);
}

// Umbrales idénticos a WALLESCLAVO2 (histéresis por estado de origen), más
// un estado FALLA nuevo para tensiones < 3V (corto CP-PE o diodo ausente).
CpState EvseFsm::classify(float v) const {
  if (v < 3.0f) return CpState::FAULT;
  switch (state_) {
    case CpState::FAULT:
      if (v < 3.5f) return CpState::FAULT;
      // Sale de falla re-clasificando como si viniera de A
      [[fallthrough]];
    case CpState::A:
      if (v < 10.2f && v >= 7.4f) return CpState::B1;
      if (v < 7.4f && v >= 4.3f) return CpState::C;
      return CpState::A;
    case CpState::B1:
    case CpState::B2:
      if (v < 7.2f && v >= 4.3f) return CpState::C;
      if (v >= 10.5f) return CpState::A;
      return CpState::B1;  // se mapea a "seguir en B" (B1 o B2)
    case CpState::C:
      if (v >= 7.8f && v < 10.5f) return CpState::B1;
      if (v >= 10.5f) return CpState::A;
      return CpState::C;
  }
  return CpState::A;
}

void EvseFsm::update(float cpVolts, uint32_t nowMs) {
  CpState next = classify(cpVolts);
  if (next != candidate_) {
    candidate_ = next;
    candidateSinceMs_ = nowMs;
    return;
  }
  if (nowMs - candidateSinceMs_ < cfg::DEBOUNCE_MS) return;
  if (candidate_ == state_) return;
  // B1 candidato estando en B2: seguimos en B2 (mismo estado físico).
  if (candidate_ == CpState::B1 && state_ == CpState::B2) return;
  state_ = candidate_;
  stateSinceMs_ = nowMs;
}

EvseFsm::Outputs EvseFsm::computeOutputs(bool offer, uint16_t currentDa, uint32_t nowMs) {
  Outputs out{cfg::PWM_MAX, false};

  // Sin oferta de energía: CP en DC (+12V; el EV lo baja a +9V si está
  // conectado) y relé abierto. B2 vuelve a B1 para repetir el handshake.
  if (!offer || currentDa < cfg::MIN_CURRENT_DA) {
    if (state_ == CpState::B2) {
      state_ = CpState::B1;
      stateSinceMs_ = nowMs;
    }
    pwmActive_ = false;
    return out;
  }

  switch (state_) {
    case CpState::A:
    case CpState::FAULT:
      pwmActive_ = false;
      return out;

    case CpState::B1:
      // Handshake: +9V DC durante HANDSHAKE_B1_MS antes de oscilar.
      if (nowMs - stateSinceMs_ >= cfg::HANDSHAKE_B1_MS) {
        state_ = CpState::B2;
        stateSinceMs_ = nowMs;
      } else {
        pwmActive_ = false;
        return out;
      }
      [[fallthrough]];

    case CpState::B2:
    case CpState::C:
      if (!pwmActive_) {
        pwmActive_ = true;
        pwmSinceMs_ = nowMs;
      }
      out.duty = dutyForCurrentDa(currentDa);
      // Relé: solo en C, tras RELAY_DELAY_MS en C Y con el PWM ya estable
      // ese mismo tiempo (cubre la reanudación tras una pausa estando en C).
      out.relayClosed = state_ == CpState::C && (nowMs - stateSinceMs_ >= cfg::RELAY_DELAY_MS) &&
                        (nowMs - pwmSinceMs_ >= cfg::RELAY_DELAY_MS);
      return out;
  }
  return out;
}

pintuev::EvseState EvseFsm::protoState() const {
  switch (state_) {
    case CpState::A:     return pintuev::EvseState::A_STANDBY;
    case CpState::B1:
    case CpState::B2:    return pintuev::EvseState::B_CONNECTED;
    case CpState::C:     return pintuev::EvseState::C_CHARGING;
    case CpState::FAULT: return pintuev::EvseState::FAULT;
  }
  return pintuev::EvseState::FAULT;
}

const char* EvseFsm::name() const {
  switch (state_) {
    case CpState::A:     return "A";
    case CpState::B1:    return "B1";
    case CpState::B2:    return "B2";
    case CpState::C:     return "C";
    case CpState::FAULT: return "FALLA";
  }
  return "?";
}
