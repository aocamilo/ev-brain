#include "uplink.h"

#include <ArduinoJson.h>
#include <WiFi.h>
#include <espMqttClient.h>

#include <atomic>

#include "app_config.h"
#include "ota.h"
#include "reports.h"
#include "sessions.h"
#include "storage.h"
#include "util.h"

namespace master {

namespace {

constexpr size_t RX_TOPIC_MAX = 128;
constexpr size_t RX_PAYLOAD_MAX = 1024;
constexpr UBaseType_t RX_QUEUE_LEN = 6;
constexpr UBaseType_t ACK_QUEUE_LEN = 16;

struct RxMsg {
  char topic[RX_TOPIC_MAX];
  uint16_t len;
  uint8_t payload[RX_PAYLOAD_MAX];
};

MqttClient* s_client = nullptr;  // espMqttClient o espMqttClientSecure según config
QueueHandle_t s_rxQueue = nullptr;
QueueHandle_t s_ackQueue = nullptr;
std::atomic<bool> s_evConnected{false};
std::atomic<bool> s_evDisconnected{false};
std::atomic<uint8_t> s_lastDisconnectReason{0};

bool s_isConnected = false;  // visto desde loop()
uint32_t s_connectedSinceMs = 0;
uint32_t s_nextAttemptMs = 0;
uint32_t s_backoffMs = MQTT_BACKOFF_MIN_MS;
bool s_blockedNoCa = false;

char s_base[96];         // "sites/{site}/"
char s_willTopic[128];
char s_clientId[32];
const char* WILL_PAYLOAD = "{\"state\":\"offline\"}";

// Mensajes entrantes > RX_PAYLOAD_MAX o fragmentados se descartan: ningún
// mensaje del contrato se acerca a ese tamaño.
void onMessageCb(const espMqttClientTypes::MessageProperties&, const char* topic, const uint8_t* payload,
                 size_t len, size_t index, size_t total) {
  if (index != 0 || len != total || len > RX_PAYLOAD_MAX || strlen(topic) >= RX_TOPIC_MAX) return;
  static RxMsg msg;  // solo la tarea MQTT escribe aquí
  strlcpy(msg.topic, topic, sizeof(msg.topic));
  msg.len = (uint16_t)len;
  memcpy(msg.payload, payload, len);
  if (xQueueSend(s_rxQueue, &msg, 0) != pdTRUE) {
    Serial.println("[MQTT] Cola RX llena, mensaje descartado");
  }
}

template <typename T>
void configureClient(T& c) {
  c.setServer(g_settings.mqttHost, g_settings.mqttPort);
  c.setClientId(s_clientId);
  c.setKeepAlive(MQTT_KEEPALIVE_S);
  // clean session: el reenvío de lo crítico (finished) lo gestiona sessions
  // con su propio outbox persistente, no la sesión del broker.
  c.setCleanSession(true);
  c.setWill(s_willTopic, 1, true, WILL_PAYLOAD);
  if (g_settings.mqttUser[0]) c.setCredentials(g_settings.mqttUser, g_settings.mqttPass);
  c.onConnect([](bool) { s_evConnected = true; });
  c.onDisconnect([](espMqttClientTypes::DisconnectReason r) {
    s_lastDisconnectReason = static_cast<uint8_t>(r);
    s_evDisconnected = true;
  });
  c.onMessage(onMessageCb);
  c.onPublish([](uint16_t packetId) { xQueueSend(s_ackQueue, &packetId, 0); });
}

bool topicIs(const char* topic, const char* suffix) {
  size_t bl = strlen(s_base);
  return strncmp(topic, s_base, bl) == 0 && strcmp(topic + bl, suffix) == 0;
}

void onConnectedMainLoop() {
  s_isConnected = true;
  s_connectedSinceMs = millis();
  s_backoffMs = MQTT_BACKOFF_MIN_MS;
  Serial.printf("[MQTT] Conectado a %s:%u como %s\n", g_settings.mqttHost, g_settings.mqttPort, s_clientId);

  char buf[128];
  snprintf(buf, sizeof(buf), "{\"state\":\"online\",\"fw_version\":\"%s\",\"uptime_s\":%lu}", FW_VERSION,
           (unsigned long)(millis() / 1000));
  uplinkPublish("central/status", buf, 1, true);

  const char* subs[] = {"central/config", "server/auth/response", "server/commands/stop", "server/ota/command"};
  for (const char* s : subs) {
    char t[160];
    snprintf(t, sizeof(t), "%s%s", s_base, s);
    s_client->subscribe(t, 1);
  }
  sessionsOnUplinkConnected();
  otaOnUplinkConnected();
  reportsRequestInventory();
}

void dispatch(const RxMsg& m) {
  if (topicIs(m.topic, "server/ota/command")) {
    otaOnCommand(m.payload, m.len);
    return;
  }
  JsonDocument doc;
  if (deserializeJson(doc, m.payload, m.len)) {
    Serial.printf("[MQTT] JSON inválido en %s\n", m.topic);
    return;
  }
  if (topicIs(m.topic, "central/config")) {
    sessionsOnSiteConfig(doc);
  } else if (topicIs(m.topic, "server/auth/response")) {
    sessionsOnAuthResponse(doc);
  } else if (topicIs(m.topic, "server/commands/stop")) {
    sessionsOnServerStop(doc);
  }
}

}  // namespace

// Host + sitio + usuario: el broker de producción no acepta anónimos. Un
// maestro recién flasheado ya trae el host por defecto pero no credenciales:
// queda "sin_configurar" (operación local) en vez de reintentar un CONNECT
// que el broker rechazaría.
bool uplinkConfigured() {
  return g_settings.mqttHost[0] != '\0' && g_settings.siteId[0] != '\0' && g_settings.mqttUser[0] != '\0';
}
bool uplinkConnected() { return s_isConnected && s_client && s_client->connected(); }
uint32_t uplinkConnectedSinceMs() { return s_connectedSinceMs; }

const char* uplinkStateText() {
  if (!uplinkConfigured()) return "sin_configurar";
  if (s_blockedNoCa) return "tls_sin_ca";
  if (WiFi.status() != WL_CONNECTED) return "sin_wifi";
  if (uplinkConnected()) return "conectado";
  if (s_client && !s_client->disconnected()) return "conectando";
  return "desconectado";
}

void uplinkBegin() {
  snprintf(s_base, sizeof(s_base), "sites/%s/", g_settings.siteId);
  snprintf(s_willTopic, sizeof(s_willTopic), "%scentral/status", s_base);
  uint8_t mac[6];
  WiFi.macAddress(mac);
  snprintf(s_clientId, sizeof(s_clientId), "pintuev-central-%02x%02x%02x", mac[3], mac[4], mac[5]);

  if (!uplinkConfigured()) {
    Serial.println("[MQTT] Sin servidor configurado: solo operación local");
    return;
  }
  s_rxQueue = xQueueCreate(RX_QUEUE_LEN, sizeof(RxMsg));
  s_ackQueue = xQueueCreate(ACK_QUEUE_LEN, sizeof(uint16_t));

  if (g_settings.mqttTls) {
    auto* c = new espMqttClientSecure(espMqttClientTypes::UseInternalTask::YES);
    if (g_settings.caPem.length() > 0) {
      c->setCACert(g_settings.caPem.c_str());  // g_settings vive todo el programa
    } else if (g_settings.mqttTlsInsecure) {
      Serial.println("[MQTT] AVISO: TLS SIN verificar certificado (solo pruebas)");
      c->setInsecure();
    } else {
      // TLS sin CA ni opt-in explícito: no conectamos en vez de aceptar
      // cualquier certificado en silencio.
      Serial.println("[MQTT] TLS activo pero sin CA: configure la CA o habilite 'tls inseguro'");
      s_blockedNoCa = true;
    }
    configureClient(*c);
    s_client = c;
  } else {
    auto* c = new espMqttClient(espMqttClientTypes::UseInternalTask::YES);
    configureClient(*c);
    s_client = c;
  }
}

void uplinkLoop() {
  if (!s_client) return;

  if (s_evDisconnected.exchange(false)) {
    if (s_isConnected) {
      Serial.printf("[MQTT] Desconectado (%s)\n",
                    espMqttClientTypes::disconnectReasonToString(
                        static_cast<espMqttClientTypes::DisconnectReason>(s_lastDisconnectReason.load())));
    }
    s_isConnected = false;
  }
  if (s_evConnected.exchange(false)) onConnectedMainLoop();

  // Backoff exponencial 1 s -> 60 s entre intentos.
  if (!s_blockedNoCa && WiFi.status() == WL_CONNECTED && s_client->disconnected() &&
      (int32_t)(millis() - s_nextAttemptMs) >= 0) {
    Serial.printf("[MQTT] Conectando a %s:%u%s (backoff %lus)\n", g_settings.mqttHost, g_settings.mqttPort,
                  g_settings.mqttTls ? " TLS" : "", (unsigned long)(s_backoffMs / 1000));
    s_client->connect();
    s_nextAttemptMs = millis() + s_backoffMs;
    s_backoffMs = min(s_backoffMs * 2, MQTT_BACKOFF_MAX_MS);
  }

  RxMsg* msg = nullptr;
  static RxMsg rx;  // grande: fuera del stack de loop()
  for (int i = 0; i < 4 && xQueueReceive(s_rxQueue, &rx, 0) == pdTRUE; i++) {
    msg = &rx;
    dispatch(*msg);
  }
  uint16_t pid;
  while (xQueueReceive(s_ackQueue, &pid, 0) == pdTRUE) sessionsOnPublishAck(pid);
}

uint16_t uplinkPublishBin(const char* suffix, const uint8_t* data, size_t len, uint8_t qos, bool retain) {
  if (!uplinkConnected()) return 0;
  char topic[160];
  snprintf(topic, sizeof(topic), "%s%s", s_base, suffix);
  return s_client->publish(topic, qos, retain, data, len);
}

uint16_t uplinkPublish(const char* suffix, const char* payload, uint8_t qos, bool retain) {
  return uplinkPublishBin(suffix, reinterpret_cast<const uint8_t*>(payload), strlen(payload), qos, retain);
}

}  // namespace master
