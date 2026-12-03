// =========================================================================
// PINTU EV — EQUIPO INDIVIDUAL (env "individual"): un solo ESP32-S3 que es
// cargador Y maestro a la vez, para el cliente que tiene un cargador en su
// casa y quiere verlo/cobrarlo desde el servidor sin comprar un maestro.
//
// Corre el firmware del cargador (src/charger) y el del maestro (src/master)
// en el mismo loop. Entre ellos va el MISMO protocolo LAN v2 (HMAC +
// anti-replay) por un transporte en memoria (pintuev_loopback) en vez de UDP,
// así no hay una segunda implementación de sesiones/MQTT/OTA que mantener.
//
// Diferencias con el par maestro + cargador:
//   - El cargador se auto-provisiona como ID 1 con la lan_key del maestro.
//   - WiFi y panel :80 = del cargador. Panel del maestro (servidor MQTT) = :8080.
//   - Consola: la del cargador; "m <cmd>" va al maestro.
//   - Enchufar = pedir autorización al servidor; sin servidor en 20 s, carga
//     local (no se cobra). Un "no autorizado" del servidor sí bloquea.
//   - Se actualiza por OTA como "central" (esta misma imagen); una imagen de
//     cargador suelto se rechaza. Sin medidor de acometida.
// =========================================================================
#include <Arduino.h>
#include <string.h>

#include "../charger/app.h"
#include "../master/storage.h"

void charger_setup();
void charger_loop();
void master_setup();
void master_loop();

void setup() {
  // Primero el cargador: deja salidas seguras y enciende el WiFi (la lan_key
  // del maestro se genera con la radio encendida = RNG real).
  charger_setup();
  master_setup();

  // Auto-provisión en memoria en cada arranque: ID 1 + la clave del maestro.
  app.cfg.chargerId = 1;
  memcpy(app.cfg.lanKey, master::g_lanKey, pintuev::LAN_KEY_SIZE);
  app.cfg.hasKey = true;

  Serial.println("[INDIVIDUAL] Cargador + maestro en un equipo. Panel cargador :80, servidor MQTT :8080");
  enableLoopWDT();
}

void loop() {
  charger_loop();
  master_loop();
  delay(1);  // cede CPU a la tarea IDLE / WiFi
}
