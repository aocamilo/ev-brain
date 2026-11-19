// =========================================================================
// LED RGB WS2812 (GPIO48). Colores (ver README-charger.md):
//   rojo fijo        sobrecorriente o falla CP
//   magenta parpad.  modo esclavo SIN provisionar (falta id o lan_key)
//   amarillo parpad. OTA en curso
//   rojo parpad.     esclavo: watchdog (sin CMD del maestro)
//   verde fijo       cargando (relé cerrado)
//   verde parpad.    sesión abierta sin entregar energía (pausa / EV en B)
//   naranja          vehículo conectado sin sesión
//   azul             standby autónomo
//   cian             standby esclavo con maestro OK
// =========================================================================
#pragma once

#include <stdint.h>

namespace led {

enum class Pattern : uint8_t {
  FAULT, NOT_PROVISIONED, OTA, WATCHDOG, CHARGING, SESSION_IDLE, EV_CONNECTED, STANDBY_AUTO, STANDBY_SLAVE,
};

void begin();
void show(Pattern p, uint32_t nowMs);

}  // namespace led
