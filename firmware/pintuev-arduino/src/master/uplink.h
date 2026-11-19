// =========================================================================
// Uplink MQTT hacia el servidor (contrato docs/20-protocolo-mqtt.md).
//
// Usa espMqttClient con su tarea interna de FreeRTOS: el connect TCP/TLS es
// bloqueante y, si corriera en loop(), dejaría a los cargadores sin CMD más
// de CHARGER_WATCHDOG_MS (corte por watchdog). Los callbacks de la librería
// corren en esa tarea, así que solo encolan; todo se procesa en loop().
// =========================================================================
#pragma once

#include <Arduino.h>

namespace master {

void uplinkBegin();
void uplinkLoop();

bool uplinkConfigured();  // hay host MQTT configurado
bool uplinkConnected();
const char* uplinkStateText();
uint32_t uplinkConnectedSinceMs();

// `suffix` va después de "sites/{site_id}/", p. ej. "central/status".
// Devuelve el packetId (QoS1: !=0 si quedó encolado; QoS0: 1 si ok), 0 si falló.
uint16_t uplinkPublish(const char* suffix, const char* payload, uint8_t qos, bool retain);
uint16_t uplinkPublishBin(const char* suffix, const uint8_t* data, size_t len, uint8_t qos, bool retain);

}  // namespace master
