// =========================================================================
// OTA remoto (sites/{site}/server/ota/command -> central/ota/status).
//  - target "central": descarga HTTP(S) en una tarea propia (el loop sigue
//    enviando CMD a los cargadores), verifica tamaño + SHA-256 y reinicia.
//    Rollback de app del bootloader: la imagen nueva se confirma solo tras
//    conectar MQTT; si no lo logra en OTA_VERIFY_WINDOW_MS vuelve a la anterior.
//  - target "charger": reenvía un OtaPayload por LAN y traduce OtaStatus.
// =========================================================================
#pragma once

#include <Arduino.h>

#include "pintuev_proto.h"

namespace master {

void otaBegin();  // llamar al inicio de setup()
void otaLoop();
void otaOnCommand(const uint8_t* payload, size_t len);
void otaOnChargerStatus(uint8_t id, const pintuev::OtaStatusPayload& st);
void otaOnUplinkConnected();
bool otaCentralBusy();
const char* otaCentralStateText();

}  // namespace master
