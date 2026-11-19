// =========================================================================
// OTA remoto (ordenado por el maestro con OtaPayload) + rollback de imagen.
//
// La descarga es NO bloqueante: un paso por vuelta del loop (salvo la
// conexión TCP/TLS inicial, que puede tardar 1-3 s; durante toda la OTA las
// salidas están forzadas a estado seguro).
// =========================================================================
#pragma once

#include <stdint.h>

#include "pintuev_proto.h"

namespace ota {

// Códigos propios (negativos) en OtaStatusPayload.error_code. Los positivos
// son Update.getError() (UPDATE_ERROR_*).
enum Err : int16_t {
  ERR_OK            = 0,
  ERR_BAD_REQUEST   = -1,   // url no http(s), tamaño 0 o mayor que la partición
  ERR_SIZE_MISMATCH = -3,   // Content-Length o bytes recibidos != size
  ERR_SHA_MISMATCH  = -4,   // sha256 de lo descargado != sha256 del payload
  ERR_TIMEOUT       = -5,   // sin datos durante DOWNLOAD_IDLE_TIMEOUT_MS
  ERR_DISCONNECTED  = -6,   // el servidor cerró antes de completar
  // -21..-31: error de conexión de HTTPClient (HTTPC_ERROR_*), como -(20 - err)
  // -100..-599: estado HTTP distinto de 200, como -status
};

using StatusSender = bool (*)(const pintuev::OtaStatusPayload&);

void begin(StatusSender sender);
// `busy` = hay sesión activa o vehículo conectado (B/C): se responde
// REJECTED_BUSY sin descargar nada.
void onRequest(const pintuev::OtaPayload& p, bool busy);
void loop(uint32_t nowMs);
bool inProgress();  // descarga en curso o reinicio pendiente

// --- Rollback (CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=1 en el core) ---
// true si esta imagen arrancó en estado PENDING_VERIFY (recién actualizada).
bool pendingVerify();
// Llamar en cada vuelta: `healthy` = criterio de salud cumplido. Marca la
// imagen como válida o, si vence ROLLBACK_DEADLINE_MS, vuelve a la anterior.
void rollbackLoop(uint32_t nowMs, bool healthy);

}  // namespace ota
