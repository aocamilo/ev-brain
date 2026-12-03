#include "ota.h"

#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <Update.h>
#include <WiFi.h>
#include <esp_ota_ops.h>
#include <mbedtls/sha256.h>

#include <atomic>

#include "app_config.h"
#include "lan.h"
#include "sessions.h"
#include "storage.h"
#include "uplink.h"
#include "util.h"

// El core de Arduino (esp32-hal-misc.c, initArduino) confirma automáticamente
// una imagen OTA en PENDING_VERIFY salvo que esta función devuelva true. El
// bootloader precompilado del core 3.3 trae CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y,
// así que tomamos el control: la imagen se confirma recién cuando demostró
// poder llegar al servidor (MQTT conectado). En arranques normales (flasheo
// por USB) el estado no es PENDING_VERIFY y esto no tiene efecto.
extern "C" bool verifyRollbackLater() { return true; }

namespace master {

using namespace pintuev;

namespace {

// Códigos de error propios (negativos). Los positivos son Update.getError()
// o, para -3, ver campo http_status del log.
constexpr int16_t E_BAD_COMMAND = -1;
constexpr int16_t E_HTTP_CONNECT = -2;
constexpr int16_t E_HTTP_STATUS = -3;
constexpr int16_t E_SIZE_MISMATCH = -4;
constexpr int16_t E_SHA_MISMATCH = -5;
constexpr int16_t E_UPDATE_BEGIN = -6;
constexpr int16_t E_WRITE = -7;
constexpr int16_t E_STREAM_TIMEOUT = -8;
constexpr int16_t E_UPDATE_END = -9;
constexpr int16_t E_ROLLED_BACK = -10;
constexpr int16_t E_NO_MEMORY = -11;
constexpr int16_t E_BUSY = -12;
constexpr int16_t E_URL_TOO_LONG = -14;
constexpr int16_t E_CHARGER_NO_RESPONSE = -21;
constexpr int16_t E_NO_CHARGERS = -22;

constexpr size_t CENTRAL_URL_MAX = 512;

struct CentralJob {
  uint32_t otaId;
  uint32_t size;
  uint8_t sha[32];
  char version[FW_VERSION_LEN];
  char url[CENTRAL_URL_MAX];
};

CentralJob s_job;
std::atomic<bool> s_jobRunning{false};
std::atomic<bool> s_jobDone{false};
std::atomic<int16_t> s_jobError{0};
std::atomic<uint8_t> s_jobProgress{0};
uint8_t s_lastPublishedPct = 0;
bool s_pendingVerify = false;   // esta imagen arrancó en PENDING_VERIFY
bool s_bootedFromOta = false;   // idem, conservado para el reporte

struct RelayJob {
  bool active;           // esperando respuesta / en progreso
  uint32_t otaId;        // 0 = nunca hubo
  OtaPayload payload;
  uint8_t tries;
  uint32_t lastSendMs;
  bool gotStatus;
  uint8_t lastState;
  uint8_t lastPct;
};
RelayJob s_relay[MAX_CHARGERS + 1];

void publishStatus(uint32_t otaId, bool central, int chargerId, const char* state, uint8_t pct, int16_t err,
                   const char* version) {
  JsonDocument doc;
  doc["ota_id"] = otaId;
  doc["target"] = central ? "central" : "charger";
  if (central) doc["charger_id"] = nullptr;
  else doc["charger_id"] = chargerId;
  doc["state"] = state;
  doc["progress_pct"] = pct;
  doc["error_code"] = err;
  doc["version"] = version;
  char buf[256];
  size_t n = serializeJson(doc, buf, sizeof(buf));
  if (n > 0 && n < sizeof(buf)) uplinkPublish("central/ota/status", buf, 1, false);
  Serial.printf("[OTA] %s\n", buf);
}

const char* otaStateToString(uint8_t s) {
  switch (static_cast<OtaState>(s)) {
    case OtaState::DOWNLOADING: return "downloading";
    case OtaState::SUCCESS: return "success";
    case OtaState::FAILED: return "failed";
    case OtaState::REJECTED_BUSY: return "rejected_busy";
    default: return nullptr;  // IDLE no se reporta
  }
}

// --- Descarga del firmware del maestro (tarea FreeRTOS) ------------------
void centralTask(void*) {
  int16_t err = 0;
  const bool https = strncmp(s_job.url, "https://", 8) == 0;
  NetworkClient* client = nullptr;
  if (https) {
    auto* sc = new (std::nothrow) NetworkClientSecure();
    // setInsecure() es aceptable AQUÍ: la integridad de la imagen no depende
    // de TLS sino del SHA-256 recibido por el canal MQTT autenticado (y con
    // TLS verificado en producción). Una imagen alterada en tránsito o en el
    // servidor de descargas no pasa la verificación y se aborta.
    if (sc) sc->setInsecure();
    client = sc;
  } else {
    client = new (std::nothrow) NetworkClient();
  }
  HTTPClient* http = client ? new (std::nothrow) HTTPClient() : nullptr;
  mbedtls_sha256_context sha;
  mbedtls_sha256_init(&sha);
  bool updateBegun = false;

  if (!client || !http) {
    err = E_NO_MEMORY;
  } else {
    http->setConnectTimeout(OTA_HTTP_TIMEOUT_MS);
    http->setTimeout(OTA_HTTP_TIMEOUT_MS);
    http->setFollowRedirects(HTTPC_STRICT_FOLLOW_REDIRECTS);
    if (!http->begin(*client, s_job.url)) {
      err = E_HTTP_CONNECT;
    } else {
      int code = http->GET();
      int len = http->getSize();
      if (code != HTTP_CODE_OK) {
        Serial.printf("[OTA] HTTP status %d\n", code);
        err = code < 0 ? E_HTTP_CONNECT : E_HTTP_STATUS;
      } else if (len > 0 && (uint32_t)len != s_job.size) {
        err = E_SIZE_MISMATCH;
      } else if (!Update.begin(s_job.size, U_FLASH)) {
        err = Update.getError() ? Update.getError() : E_UPDATE_BEGIN;
      } else {
        updateBegun = true;
        mbedtls_sha256_starts(&sha, 0);
        NetworkClient* stream = http->getStreamPtr();
        static uint8_t buf[2048];
        uint32_t got = 0, lastData = millis();
        while (got < s_job.size && err == 0) {
          size_t avail = stream->available();
          if (avail == 0) {
            if (!stream->connected() || since(lastData) > OTA_HTTP_TIMEOUT_MS) err = E_STREAM_TIMEOUT;
            else vTaskDelay(pdMS_TO_TICKS(5));
            continue;
          }
          size_t want = min<size_t>(min<size_t>(avail, sizeof(buf)), s_job.size - got);
          int n = stream->read(buf, want);
          if (n <= 0) continue;
          lastData = millis();
          mbedtls_sha256_update(&sha, buf, n);
          if (Update.write(buf, n) != (size_t)n) {
            err = Update.getError() ? Update.getError() : E_WRITE;
            break;
          }
          got += n;
          s_jobProgress = (uint8_t)((uint64_t)got * 100 / s_job.size);
        }
        if (err == 0) {
          uint8_t digest[32];
          mbedtls_sha256_finish(&sha, digest);
          uint8_t diff = 0;
          for (int i = 0; i < 32; i++) diff |= digest[i] ^ s_job.sha[i];
          if (diff != 0) {
            err = E_SHA_MISMATCH;
          } else if (!Update.end(true)) {  // tamaño ya verificado arriba
            err = Update.getError() ? Update.getError() : E_UPDATE_END;
          }
        }
      }
      http->end();
    }
  }
  if (err != 0 && updateBegun && Update.isRunning()) Update.abort();
  mbedtls_sha256_free(&sha);
  delete http;
  delete client;
  s_jobError = err;
  s_jobDone = true;
  vTaskDelete(nullptr);
}

void handleCentralCommand(JsonDocument& doc, uint32_t otaId, const char* version) {
  if (s_jobRunning) {
    publishStatus(otaId, true, 0, "rejected_busy", 0, E_BUSY, FW_VERSION);
    return;
  }
  // Decisión: el maestro se puede actualizar con sesiones en curso (los
  // cargadores las suspenden por watchdog y las reanudan con la misma
  // session_id dentro de SESSION_RESUME_WINDOW_MS), salvo si alguna arrancó
  // hace menos de 60 s: ahí el EV está negociando y cortar es lo más molesto.
  if (sessionsStartedWithin(OTA_RECENT_START_MS)) {
    publishStatus(otaId, true, 0, "rejected_busy", 0, E_BUSY, FW_VERSION);
    return;
  }
  const char* url = doc["url"] | "";
  const char* shaHex = doc["sha256"] | "";
  const uint32_t size = doc["size"] | 0;
  CentralJob& j = s_job;
  memset(&j, 0, sizeof(j));
  j.otaId = otaId;
  j.size = size;
  strlcpy(j.version, version, sizeof(j.version));
  const bool urlOk = strncmp(url, "http://", 7) == 0 || strncmp(url, "https://", 8) == 0;
  if (strlen(url) >= sizeof(j.url)) {
    publishStatus(otaId, true, 0, "failed", 0, E_URL_TOO_LONG, FW_VERSION);
    return;
  }
  if (!urlOk || size == 0 || !parseHexKey(shaHex, j.sha)) {
    publishStatus(otaId, true, 0, "failed", 0, E_BAD_COMMAND, FW_VERSION);
    return;
  }
  strlcpy(j.url, url, sizeof(j.url));
  s_jobDone = false;
  s_jobError = 0;
  s_jobProgress = 0;
  s_lastPublishedPct = 0;
  s_jobRunning = true;
  // Prioridad 1 (= loop): comparte CPU sin bloquear el envío de CMD.
  if (xTaskCreatePinnedToCore(centralTask, "ota_central", 12288, nullptr, 1, nullptr, 0) != pdPASS) {
    s_jobRunning = false;
    publishStatus(otaId, true, 0, "failed", 0, E_NO_MEMORY, FW_VERSION);
    return;
  }
  publishStatus(otaId, true, 0, "downloading", 0, 0, version);
}

void startRelay(uint8_t id, uint32_t otaId, const OtaPayload& p) {
  RelayJob& r = s_relay[id];
  memset(&r, 0, sizeof(r));
  r.active = true;
  r.otaId = otaId;
  r.payload = p;
  r.lastSendMs = millis() - OTA_RELAY_RETRY_MS;  // primer envío en el siguiente loop
  r.lastState = 0xFF;
}

void handleChargerCommand(JsonDocument& doc, uint32_t otaId, const char* version) {
  const int target = doc["charger_id"] | 0;
  const char* url = doc["url"] | "";
  const char* shaHex = doc["sha256"] | "";
  OtaPayload p;
  memset(&p, 0, sizeof(p));
  p.ota_id = otaId;
  p.size = doc["size"] | 0;
  strlcpy(p.version, version, sizeof(p.version));
  const bool urlOk = strncmp(url, "http://", 7) == 0 || strncmp(url, "https://", 8) == 0;
  if (strlen(url) >= OTA_URL_LEN) {
    publishStatus(otaId, false, target, "failed", 0, E_URL_TOO_LONG, "");
    return;
  }
  if (!urlOk || p.size == 0 || !parseHexKey(shaHex, p.sha256) || (target != 0 && !validChargerId(target))) {
    publishStatus(otaId, false, target, "failed", 0, E_BAD_COMMAND, "");
    return;
  }
  strlcpy(p.url, url, sizeof(p.url));
  if (target != 0) {
    startRelay((uint8_t)target, otaId, p);
    return;
  }
  // charger_id 0/ausente = todos los cargadores vistos online.
  uint8_t n = 0;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    if (chargerOnline(id)) {
      startRelay(id, otaId, p);
      n++;
    }
  }
  if (n == 0) publishStatus(otaId, false, 0, "failed", 0, E_NO_CHARGERS, "");
}

}  // namespace

void otaBegin() {
  const esp_partition_t* running = esp_ota_get_running_partition();
  esp_ota_img_states_t st;
  if (running && esp_ota_get_state_partition(running, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY) {
    s_pendingVerify = true;
    s_bootedFromOta = true;
    Serial.printf("[OTA] Imagen nueva %s pendiente de verificación (%lus para conectar MQTT)\n", FW_VERSION,
                  (unsigned long)(OTA_VERIFY_WINDOW_MS / 1000));
  }
  memset(s_relay, 0, sizeof(s_relay));
}

void otaOnUplinkConnected() {
  if (s_pendingVerify) {
    esp_ota_mark_app_valid_cancel_rollback();
    s_pendingVerify = false;
    Serial.println("[OTA] Imagen confirmada (rollback cancelado)");
  }
  PendingOta p;
  if (loadPendingOta(p)) {
    if (s_bootedFromOta) {
      publishStatus(p.otaId, true, 0, "success", 100, 0, FW_VERSION);
    } else {
      // Arrancó la imagen anterior: el bootloader hizo rollback (o el
      // reinicio no llegó a aplicar la nueva).
      publishStatus(p.otaId, true, 0, "failed", 100, E_ROLLED_BACK, FW_VERSION);
    }
    clearPendingOta();
  }
}

void otaLoop() {
  // Ventana de verificación vencida sin MQTT => volver a la imagen anterior.
  if (s_pendingVerify && millis() > OTA_VERIFY_WINDOW_MS) {
    Serial.println("[OTA] Sin MQTT dentro de la ventana: rollback a la imagen anterior");
    Serial.flush();
    esp_ota_mark_app_invalid_rollback_and_reboot();
  }

  if (s_jobRunning) {
    const uint8_t pct = s_jobProgress;
    if (pct >= s_lastPublishedPct + 10 && pct < 100) {
      s_lastPublishedPct = pct - pct % 10;
      publishStatus(s_job.otaId, true, 0, "downloading", s_lastPublishedPct, 0, s_job.version);
    }
    if (s_jobDone) {
      s_jobRunning = false;
      const int16_t err = s_jobError;
      if (err == 0) {
        // "success" se publica DESPUÉS del reinicio, con la versión que corre.
        PendingOta p;
        memset(&p, 0, sizeof(p));
        p.valid = 1;
        p.otaId = s_job.otaId;
        strlcpy(p.version, s_job.version, sizeof(p.version));
        savePendingOta(p);
        publishStatus(s_job.otaId, true, 0, "downloading", 100, 0, s_job.version);
        Serial.println("[OTA] Imagen verificada (tamaño + SHA-256), reiniciando");
        scheduleRestart(1500);
      } else {
        publishStatus(s_job.otaId, true, 0, "failed", s_jobProgress, err, FW_VERSION);
      }
    }
  }

  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    RelayJob& r = s_relay[id];
    // El "success" del cargador es un único datagrama antes de reiniciar y
    // puede perderse. Si su telemetría ya muestra la versión destino, terminó bien.
    if (r.active && r.gotStatus && chargerOnline(id) && r.payload.version[0] != '\0' &&
        strncmp(g_chargers[id].tel.fw_version, r.payload.version, FW_VERSION_LEN) == 0) {
      r.active = false;
      r.lastState = static_cast<uint8_t>(OtaState::SUCCESS);
      Serial.printf("[OTA] Cargador %u ya corre %s: despliegue %lu completado\n", id, r.payload.version,
                    (unsigned long)r.otaId);
      publishStatus(r.otaId, false, id, "success", 100, 0, g_chargers[id].tel.fw_version);
      continue;
    }
    if (!r.active || r.gotStatus || since(r.lastSendMs) < OTA_RELAY_RETRY_MS) continue;
    if (r.tries >= OTA_RELAY_MAX_TRIES) {
      r.active = false;
      publishStatus(r.otaId, false, id, "failed", 0, E_CHARGER_NO_RESPONSE, g_chargers[id].tel.fw_version);
      continue;
    }
    lanSendOta(id, r.payload);
    r.tries++;
    r.lastSendMs = millis();
  }
}

void otaOnChargerStatus(uint8_t id, const OtaStatusPayload& st) {
  RelayJob& r = s_relay[id];
  if (r.otaId == 0 || st.ota_id != r.otaId) return;  // no es un despliegue que hayamos reenviado
  r.gotStatus = true;
  const char* s = otaStateToString(st.state);
  if (!s) return;
  const bool terminal = st.state != static_cast<uint8_t>(OtaState::DOWNLOADING);
  const bool changed = st.state != r.lastState || st.progress_pct >= r.lastPct + 10;
  if (!changed) return;
  r.lastState = st.state;
  r.lastPct = st.progress_pct - st.progress_pct % 10;
  if (terminal) r.active = false;
  publishStatus(st.ota_id, false, id, s, st.progress_pct, st.error_code, st.version);
}

void otaOnCommand(const uint8_t* payload, size_t len) {
  JsonDocument doc;
  if (deserializeJson(doc, payload, len)) {
    Serial.println("[OTA] Comando con JSON inválido");
    return;
  }
  const uint32_t otaId = doc["ota_id"] | 0;
  const char* target = doc["target"] | "";
  const char* version = doc["version"] | "";
  Serial.printf("[OTA] Comando ota_id=%lu target=%s version=%s\n", (unsigned long)otaId, target, version);
  if (strcmp(target, "central") == 0) {
    handleCentralCommand(doc, otaId, version);
  } else if (strcmp(target, "charger") == 0) {
    handleChargerCommand(doc, otaId, version);
  } else {
    publishStatus(otaId, true, 0, "failed", 0, E_BAD_COMMAND, FW_VERSION);
  }
}

bool otaCentralBusy() { return s_jobRunning; }

const char* otaCentralStateText() {
  if (s_jobRunning) return "descargando";
  if (s_pendingVerify) return "verificando";
  return "inactivo";
}

}  // namespace master
