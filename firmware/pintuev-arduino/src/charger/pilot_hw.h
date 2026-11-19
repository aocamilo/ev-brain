// =========================================================================
// Hardware del Control Pilot y del contactor (lo único que toca PWM/relé/ADC).
// =========================================================================
#pragma once

#include <stdint.h>

namespace pilot_hw {

// Configura relé (abierto) y PWM (+12V DC) ANTES que cualquier otra cosa.
void begin();
// Muestreo de pico positivo durante 2.5 ms y filtro 60/40 (legacy). Devuelve
// la tensión CP reconstruida en voltios.
float sampleCp();
float lastCp();
void writeDuty(uint16_t duty);   // 1023 = +12V DC
void setRelay(bool closed);      // activo en LOW
bool relayClosed();
// Estado seguro inmediato: relé abierto + CP +12V DC.
void safe();

}  // namespace pilot_hw
