#include "ota.h"

#include <Arduino.h>
#include <HTTPClient.h>
#include <NetworkClient.h>
#include <NetworkClientSecure.h>
#include <Update.h>
#include <esp_ota_ops.h>

#include "config.h"
#include "mbedtls/sha256.h"
#include "pilot_hw.h"

using namespace pintuev;

// El core decide en initArduino() si valida la imagen de inmediato. Al
// devolver true la validación queda en nuestras manos (rollbackLoop): la
// imagen nueva solo se confirma cuando demuestra estar sana.
#ifndef PINTUEV_INDIVIDUAL  // en el individual lo define el maestro (src/master/ota.cpp)
extern "C" bool verifyRollbackLater() { return true; }
#endif

namespace ota {

namespace {

constexpr uint32_t DOWNLOAD_IDLE_TIMEOUT_MS = 15000;
constexpr uint32_t RESTART_DELAY_MS = 800;

enum class Phase : uint8_t { IDLE, CONNECT, STREAM, RESTART };

StatusSender send = nullptr;
Phase phase = Phase::IDLE;
OtaPayload req;
uint32_t received = 0;
uint8_t lastPctSent = 0;
uint32_t lastDataMs = 0;
uint32_t restartAtMs = 0;
mbedtls_sha256_context sha;
bool shaActive = false;

// Resultado de la última OTA terminada: si el maestro repite la orden con el
// mismo ota_id no se reintenta, se re-emite el resultado (para reintentar,
// el maestro debe usar un ota_id nuevo).
uint32_t lastOtaId = 0;
OtaState lastState = OtaState::IDLE;
int16_t lastErr = 0;

HTTPClient http;
NetworkClient plainClient;
NetworkClientSecure tlsClient;

bool pending = false;
bool pendingChecked = false;

void sendStatus(uint32_t otaId, OtaState st, uint8_t pct, int16_t err) {
  if (!send) return;
  OtaStatusPayload s{};
  s.ota_id = otaId;
  s.state = static_cast<uint8_t>(st);
  s.progress_pct = pct;
  s.error_code = err;
  strncpy(s.version, FW_VERSION, FW_VERSION_LEN - 1);
  send(s);
}

void cleanup() {
  http.end();
  if (shaActive) {
    mbedtls_sha256_free(&sha);
    shaActive = false;
  }
}

void fail(int16_t err) {
  Serial.printf("[OTA] FALLÓ ota_id=%lu err=%d\n", static_cast<unsigned long>(req.ota_id), err);
  if (Update.isRunning()) Update.abort();
  cleanup();
  lastOtaId = req.ota_id;
  lastState = OtaState::FAILED;
  lastErr = err;
  phase = Phase::IDLE;
  sendStatus(req.ota_id, OtaState::FAILED, 0, err);
}

void doConnect() {
  const bool https = strncmp(req.url, "https://", 8) == 0;
  NetworkClient* client = &plainClient;
  if (https) {
    // setInsecure(): NO se valida el certificado del servidor. Es aceptable
    // porque la integridad de la imagen NO depende de TLS: el sha256 y el
    // tamaño viajan dentro de la trama OTA autenticada con HMAC (lan_key), y
    // solo se activa una imagen cuyo hash coincide. TLS aquí solo aporta
    // confidencialidad del binario en tránsito.
    tlsClient.setInsecure();
    client = &tlsClient;
  }
  http.setConnectTimeout(5000);
  http.setTimeout(DOWNLOAD_IDLE_TIMEOUT_MS);
  http.setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
  if (!http.begin(*client, req.url)) {
    fail(ERR_BAD_REQUEST);
    return;
  }
  int code = http.GET();
  if (code < 0) {
    fail(static_cast<int16_t>(-(20 - code)));
    return;
  }
  if (code != 200) {
    fail(static_cast<int16_t>(-code));
    return;
  }
  int len = http.getSize();
  if (len >= 0 && static_cast<uint32_t>(len) != req.size) {
    fail(ERR_SIZE_MISMATCH);
    return;
  }
  if (!Update.begin(req.size, U_FLASH)) {
    fail(static_cast<int16_t>(Update.getError()));
    return;
  }
  mbedtls_sha256_init(&sha);
  mbedtls_sha256_starts(&sha, 0);
  shaActive = true;
  received = 0;
  lastPctSent = 0;
  lastDataMs = millis();
  phase = Phase::STREAM;
  sendStatus(req.ota_id, OtaState::DOWNLOADING, 0, 0);
}

void finish() {
  uint8_t digest[32];
  mbedtls_sha256_finish(&sha, digest);
  uint8_t diff = 0;
  for (size_t i = 0; i < sizeof(digest); i++) diff |= digest[i] ^ req.sha256[i];
  if (diff != 0) {
    fail(ERR_SHA_MISMATCH);  // Update.abort(): la imagen nunca se activa
    return;
  }
  if (!Update.end(true)) {
    fail(static_cast<int16_t>(Update.getError()));
    return;
  }
  cleanup();
  Serial.printf("[OTA] OK ota_id=%lu -> %s, reiniciando\n", static_cast<unsigned long>(req.ota_id), req.version);
  lastOtaId = req.ota_id;
  lastState = OtaState::SUCCESS;
  lastErr = 0;
  sendStatus(req.ota_id, OtaState::SUCCESS, 100, 0);
  phase = Phase::RESTART;
  restartAtMs = millis() + RESTART_DELAY_MS;  // da tiempo a que salga el datagrama
}

void doStream(uint32_t nowMs) {
  static uint8_t buf[4096];
  NetworkClient* stream = http.getStreamPtr();
  if (!stream) {
    fail(ERR_DISCONNECTED);
    return;
  }
  // Acotado a 2 bloques por vuelta para no frenar el resto del loop.
  for (int i = 0; i < 2 && received < req.size; i++) {
    int avail = stream->available();
    if (avail <= 0) break;
    size_t want = min(static_cast<size_t>(avail), sizeof(buf));
    want = min(want, static_cast<size_t>(req.size - received));
    int n = stream->read(buf, want);
    if (n <= 0) break;
    if (Update.write(buf, static_cast<size_t>(n)) != static_cast<size_t>(n)) {
      fail(static_cast<int16_t>(Update.getError()));
      return;
    }
    mbedtls_sha256_update(&sha, buf, static_cast<size_t>(n));
    received += static_cast<uint32_t>(n);
    lastDataMs = nowMs;
  }

  const uint8_t pct = static_cast<uint8_t>((static_cast<uint64_t>(received) * 100) / req.size);
  if (pct >= lastPctSent + 10 && received < req.size) {
    lastPctSent = pct - (pct % 10);
    sendStatus(req.ota_id, OtaState::DOWNLOADING, lastPctSent, 0);
  }

  if (received >= req.size) {
    finish();
    return;
  }
  if (!stream->connected() && stream->available() <= 0) {
    fail(ERR_DISCONNECTED);
    return;
  }
  if (nowMs - lastDataMs > DOWNLOAD_IDLE_TIMEOUT_MS) fail(ERR_TIMEOUT);
}

}  // namespace

void begin(StatusSender sender) { send = sender; }

bool inProgress() { return phase != Phase::IDLE; }

void onRequest(const OtaPayload& p, bool busy) {
  if (phase != Phase::IDLE) {
    // Repetición de la orden en curso: se ignora. Otra orden: ocupado.
    if (p.ota_id != req.ota_id) sendStatus(p.ota_id, OtaState::REJECTED_BUSY, 0, 0);
    return;
  }
  if (p.ota_id == lastOtaId && lastState != OtaState::IDLE) {
    sendStatus(p.ota_id, lastState, lastState == OtaState::SUCCESS ? 100 : 0, lastErr);
    return;
  }
  if (strncmp(p.version, FW_VERSION, FW_VERSION_LEN) == 0) {
    // Ya corre esa versión (p.ej. la orden se repite tras el reinicio).
    sendStatus(p.ota_id, OtaState::SUCCESS, 100, 0);
    return;
  }
  if (busy) {
    Serial.println("[OTA] Rechazada: sesión activa o vehículo conectado");
    sendStatus(p.ota_id, OtaState::REJECTED_BUSY, 0, 0);
    return;
  }
  req = p;
  const bool urlOk = strncmp(req.url, "http://", 7) == 0 || strncmp(req.url, "https://", 8) == 0;
  const esp_partition_t* next = esp_ota_get_next_update_partition(nullptr);
  if (!urlOk || req.size == 0 || !next || req.size > next->size) {
    fail(ERR_BAD_REQUEST);
    return;
  }
  Serial.printf("[OTA] Inicio ota_id=%lu v%s (%lu B) desde %s\n", static_cast<unsigned long>(req.ota_id),
                req.version, static_cast<unsigned long>(req.size), req.url);
  pilot_hw::safe();
  phase = Phase::CONNECT;
}

void loop(uint32_t nowMs) {
  switch (phase) {
    case Phase::IDLE:
      return;
    case Phase::CONNECT:
      pilot_hw::safe();
      doConnect();
      return;
    case Phase::STREAM:
      doStream(nowMs);
      return;
    case Phase::RESTART:
      if (static_cast<int32_t>(nowMs - restartAtMs) >= 0) {
        pilot_hw::safe();
        ESP.restart();
      }
      return;
  }
}

bool pendingVerify() {
  if (!pendingChecked) {
    pendingChecked = true;
    esp_ota_img_states_t st;
    const esp_partition_t* running = esp_ota_get_running_partition();
    pending = running && esp_ota_get_state_partition(running, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
  }
  return pending;
}

void rollbackLoop(uint32_t nowMs, bool healthy) {
  if (!pendingVerify()) return;
  if (healthy) {
    esp_ota_mark_app_valid_cancel_rollback();
    pending = false;
    Serial.println("[OTA] Imagen nueva confirmada como válida (rollback cancelado)");
  } else if (nowMs > cfg::ROLLBACK_DEADLINE_MS) {
    Serial.println("[OTA] La imagen nueva no quedó sana a tiempo: ROLLBACK a la anterior");
    pilot_hw::safe();
    delay(50);
    esp_ota_mark_app_invalid_rollback_and_reboot();
  }
}

}  // namespace ota
