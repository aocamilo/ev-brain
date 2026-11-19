// =========================================================================
// Máquina de estados J1772 (A / B1 / B2 / C / FALLA) y cálculo de salidas.
// Lógica PURA: no toca hardware. Recibe la tensión CP filtrada y el tiempo,
// devuelve el duty PWM y el estado del relé que hay que aplicar.
// =========================================================================
#pragma once

#include <stdint.h>

#include "pintuev_proto.h"

enum class CpState : uint8_t {
  A = 0,   // +12V, sin vehículo
  B1,      // +9V, handshake inicial en DC (sin PWM)
  B2,      // +9V, PWM activo, relé abierto
  C,       // +6V, vehículo pide energía
  FAULT,   // < 3V: corto / diodo ausente / lectura inválida
};

// Duty de 10 bits para una corriente en deciamperios (fórmula J1772:
// duty% = A / 0.6, válida de 6 A a 51 A). Se clampa a [MIN, MAX] del equipo.
uint16_t dutyForCurrentDa(uint16_t currentDa);

class EvseFsm {
 public:
  // Clasificación con histéresis + debounce (umbrales del legacy probado).
  void update(float cpVolts, uint32_t nowMs);

  // Calcula las salidas. `offer` = hay autorización vigente para entregar
  // energía; `currentDa` = corriente a ofrecer. Gestiona B1->B2 y el retardo
  // del relé. Debe llamarse en CADA vuelta del loop.
  struct Outputs {
    uint16_t duty;       // 0..1023 (1023 = +12V DC)
    bool relayClosed;
  };
  Outputs computeOutputs(bool offer, uint16_t currentDa, uint32_t nowMs);

  CpState state() const { return state_; }
  bool evConnected() const { return state_ == CpState::B1 || state_ == CpState::B2 || state_ == CpState::C; }
  pintuev::EvseState protoState() const;
  const char* name() const;

 private:
  CpState classify(float v) const;

  CpState state_ = CpState::A;
  CpState candidate_ = CpState::A;
  uint32_t candidateSinceMs_ = 0;
  uint32_t stateSinceMs_ = 0;
  bool pwmActive_ = false;
  uint32_t pwmSinceMs_ = 0;
};
