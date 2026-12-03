// =========================================================================
// PINTU EV — FIRMWARE ÚNICO DEL CARGADOR (env "charger"). Un mismo ESP32-S3
// sirve para los dos negocios; el modo se elige en la página de
// configuración del cargador (o "setrole" por serial) y aplica al reiniciar:
//
//   ESCLAVO     unidad / venta de carga: obedece a un maestro por la LAN
//               (UDP, pintuev_proto v2). GPIO9 a GND = wallbox autónomo.
//   INDIVIDUAL  un solo cargador sin maestro aparte: el código del maestro
//               (src/master) corre en ESTE chip y habla con el servidor por
//               MQTT. Entre ambos va el MISMO protocolo v2 (HMAC +
//               anti-replay) por un transporte en memoria (pintuev_loopback).
//
// En modo individual:
//   - El cargador se auto-provisiona en RAM como ID 1 con la lan_key del
//     maestro interno (no pisa la provisión de esclavo guardada).
//   - Panel :80 = cargador (incluye la config del servidor); panel del
//     maestro (opciones avanzadas MQTT/CA) = :8080.
//   - Enchufar = pedir autorización al servidor; sin servidor en 20 s, carga
//     local (no se cobra). Un "no autorizado" del servidor sí bloquea.
//   - Se actualiza por OTA como "central". Sin medidor de acometida.
// =========================================================================
#include <Arduino.h>
#include <string.h>

#include "../charger/app.h"
#include "../master/storage.h"

void charger_setup();
void charger_loop();
void master_setup();
void master_loop();

namespace {
bool s_masterRunning = false;
}

void setup() {
  // Primero el cargador: deja salidas seguras, carga su config (incluido el
  // modo) y enciende el WiFi (la lan_key del maestro se genera con la radio
  // encendida = RNG real).
  charger_setup();

  if (appIndividual()) {
    master_setup();
    // Auto-provisión en memoria en cada arranque: ID 1 + la clave del maestro.
    app.cfg.chargerId = 1;
    memcpy(app.cfg.lanKey, master::g_lanKey, pintuev::LAN_KEY_SIZE);
    app.cfg.hasKey = true;
    s_masterRunning = true;
    Serial.println("[MODO] INDIVIDUAL: cargador + maestro interno. Panel :80 (servidor incluido), avanzado :8080");
  } else {
    // El maestro no corre, pero se carga su config para que la página del
    // cargador pueda dejar listo el servidor ANTES de pasar a individual.
    master::storageBegin();
    Serial.println("[MODO] ESCLAVO: obedece a un maestro por la LAN");
  }
  enableLoopWDT();
}

void loop() {
  charger_loop();
  if (s_masterRunning) master_loop();
  delay(1);  // cede CPU a la tarea IDLE / WiFi
}
