#include "pilot_hw.h"

#include <Arduino.h>

#include "config.h"

namespace pilot_hw {

static float cpVolts = 12.0f;
static bool relay = false;
static uint16_t lastDuty = 0xFFFF;

void begin() {
  // Relé primero: el contactor nunca debe cerrar en el arranque.
  digitalWrite(cfg::PIN_RELE, HIGH);
  pinMode(cfg::PIN_RELE, OUTPUT);
  digitalWrite(cfg::PIN_RELE, HIGH);
  relay = false;

  ledcAttach(cfg::PIN_PWM, cfg::PWM_FREQ_HZ, cfg::PWM_RES_BITS);
  writeDuty(cfg::PWM_MAX);

  analogReadResolution(12);
  analogSetPinAttenuation(cfg::PIN_ADC_CP, ADC_11db);
}

float sampleCp() {
  uint32_t maxMv = 0;
  const uint32_t t0 = micros();
  while (micros() - t0 < cfg::CP_SAMPLE_US) {
    uint32_t mv = analogReadMilliVolts(cfg::PIN_ADC_CP);
    if (mv > maxMv) maxMv = mv;
  }
  const float v = (maxMv / 1000.0f) * cfg::CP_GAIN + cfg::CP_OFFSET;
  cpVolts = cpVolts * 0.60f + v * 0.40f;
  return cpVolts;
}

float lastCp() { return cpVolts; }

void writeDuty(uint16_t duty) {
  if (duty > cfg::PWM_MAX) duty = cfg::PWM_MAX;
  if (duty == lastDuty) return;
  lastDuty = duty;
  ledcWrite(cfg::PIN_PWM, duty);
}

void setRelay(bool closed) {
  relay = closed;
  digitalWrite(cfg::PIN_RELE, closed ? LOW : HIGH);
}

bool relayClosed() { return relay; }

void safe() {
  setRelay(false);
  writeDuty(cfg::PWM_MAX);
}

}  // namespace pilot_hw
