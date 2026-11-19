// Utilidades varias del maestro: hora NTP, hex, reinicio diferido.
#pragma once

#include <Arduino.h>

namespace master {

// true si NTP ya sincronizó (hora > 2024-01-01).
bool timeSynced();
// Escribe "YYYY-MM-DDTHH:MM:SSZ" (UTC). Devuelve false si no hay hora válida.
bool isoNow(char* out, size_t cap);

void bytesToHex(const uint8_t* in, size_t n, char* out);  // out >= 2n+1

// Reinicio diferido: deja terminar la respuesta HTTP / publicaciones.
void scheduleRestart(uint32_t delayMs);
void restartLoop();

// Diferencia de millis() a prueba de desborde.
inline uint32_t since(uint32_t t) { return millis() - t; }

}  // namespace master
