#include "pilot_hw.h"

#include <Arduino.h>
#include <driver/gpio.h>

#include "config.h"

namespace pilot_hw {

static float cpVolts = 12.0f;
static bool relay = false;
static uint16_t lastDuty = 0xFFFF;

void begin() {
  // Relé primero: el contactor (activo en LOW) nunca debe cerrar en el arranque.
  // En el core 3.x, digitalWrite() antes de pinMode() se ignora, y pinMode()
  // deja la salida en LOW (= CERRADO) un instante. Con el driver del IDF se
  // fija el nivel ALTO en el latch de salida ANTES de habilitar la salida.
  const gpio_num_t rele = static_cast<gpio_num_t>(cfg::PIN_RELE);
  gpio_set_level(rele, 1);
  gpio_set_direction(rele, GPIO_MODE_OUTPUT);
  pinMode(cfg::PIN_RELE, OUTPUT);  // registro del pin en el core (no toca el nivel)
  digitalWrite(cfg::PIN_RELE, HIGH);
  relay = false;

  ledcAttach(cfg::PIN_PWM, cfg::PWM_FREQ_HZ, cfg::PWM_RES_BITS);
  writeDuty(cfg::PWM_MAX);

  analogReadResolution(12);
  // La primera lectura inicializa el canal ADC; recién ahí se puede fijar la
  // atenuación (antes, el core 3.x la ignora con "not configured as analog").
  (void)analogReadMilliVolts(cfg::PIN_ADC_CP);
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
