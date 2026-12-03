#include "lan.h"

#include <WiFi.h>
#include <WiFiUdp.h>

#include "ota.h"
#ifdef PINTUEV_INDIVIDUAL
#include "pintuev_loopback.h"
#endif
#include "sessions.h"
#include "storage.h"
#include "util.h"

namespace master {

using namespace pintuev;

ChargerInfo g_chargers[MAX_CHARGERS + 1];

static WiFiUDP s_udp;
static bool s_udpStarted = false;
static ReplayGuard s_replay;
static uint32_t s_txSeq = 0;
static uint32_t s_lastCmdMs = 0;
static uint8_t s_rxBuf[MAX_FRAME_SIZE + 1];
static uint8_t s_txBuf[MAX_FRAME_SIZE];

bool validChargerId(int id) { return id >= 1 && id <= MAX_CHARGERS; }

bool chargerOnline(uint8_t id) {
  if (!validChargerId(id)) return false;
  const ChargerInfo& c = g_chargers[id];
  return c.seen && since(c.lastSeenMs) < CHARGER_OFFLINE_MS;
}

static void sendFrame(uint8_t id, MsgType type, const void* payload, uint16_t len) {
#ifdef PINTUEV_INDIVIDUAL
  // Equipo individual: el "cargador" vive en el mismo chip (id 1). Misma
  // trama v2 (HMAC + anti-replay), transporte en memoria en vez de UDP.
  if (id != 1) return;
  size_t n = encodeFrame(g_lanKey, type, ID_MASTER, id, g_bootCtr, s_txSeq++, payload, len, s_txBuf,
                         sizeof(s_txBuf));
  if (n > 0) loopback::push(loopback::Dir::TO_CHARGER, s_txBuf, n);
#else
  if (!s_udpStarted || WiFi.status() != WL_CONNECTED) return;
  size_t n = encodeFrame(g_lanKey, type, ID_MASTER, id, g_bootCtr, s_txSeq++, payload, len, s_txBuf,
                         sizeof(s_txBuf));
  if (n == 0) return;
  // Unicast a la última IP conocida mientras el cargador esté online; si no,
  // broadcast de subred (dst_id dentro de la trama selecciona el cargador).
  IPAddress dst = chargerOnline(id) ? g_chargers[id].ip : WiFi.broadcastIP();
  if (s_udp.beginPacket(dst, UDP_PORT_TO_CHARGER)) {
    s_udp.write(s_txBuf, n);
    s_udp.endPacket();
  }
#endif
}

void lanSendOta(uint8_t id, const OtaPayload& p) { sendFrame(id, MsgType::OTA, &p, sizeof(p)); }

static void handlePacket(size_t len, IPAddress from) {
  Header hdr;
  const uint8_t* payload = nullptr;
  DecodeResult r = decodeFrame(g_lanKey, s_rxBuf, len, hdr, payload);
  if (r != DecodeResult::OK) {
    if (r == DecodeResult::BAD_HMAC && validChargerId(hdr.src_id)) g_chargers[hdr.src_id].hmacRejects++;
    return;
  }
  if (!validChargerId(hdr.src_id)) return;
  if (hdr.dst_id != ID_MASTER && hdr.dst_id != ID_BROADCAST) return;
  ChargerInfo& c = g_chargers[hdr.src_id];
  // Anti-replay DESPUÉS del HMAC: solo tramas auténticas avanzan el contador.
  if (!s_replay.checkAndRecord(hdr.src_id, hdr.boot_ctr, hdr.seq)) {
    c.replayRejects++;
    return;
  }

  switch (static_cast<MsgType>(hdr.type)) {
    case MsgType::TELEMETRY: {
      // >= para tolerar extensiones futuras al final del struct.
      if (hdr.payload_len < sizeof(TelemetryPayload)) return;
      TelemetryPayload t;
      memcpy(&t, payload, sizeof(t));
      t.fw_version[FW_VERSION_LEN - 1] = '\0';
      const bool hadPrev = c.seen;
      const TelemetryPayload prev = c.tel;
      c.tel = t;
      c.ip = from;
      c.lastSeenMs = millis();
      c.seen = true;
      c.rxFrames++;
      sessionsOnTelemetry(hdr.src_id, hadPrev ? &prev : nullptr, t);
      break;
    }
    case MsgType::OTA_STATUS: {
      if (hdr.payload_len < sizeof(OtaStatusPayload)) return;
      OtaStatusPayload s;
      memcpy(&s, payload, sizeof(s));
      s.version[FW_VERSION_LEN - 1] = '\0';
      c.ip = from;
      c.rxFrames++;
      otaOnChargerStatus(hdr.src_id, s);
      break;
    }
    default:
      break;  // CMD / OTA no deberían llegar al maestro
  }
}

void lanBegin() {
  memset(g_chargers, 0, sizeof(g_chargers));
#ifdef PINTUEV_INDIVIDUAL
  Serial.println("[LAN] Equipo individual: enlace interno con el cargador (sin UDP)");
  return;
#endif
  s_udpStarted = s_udp.begin(UDP_PORT_TO_MASTER);
  Serial.printf("[LAN] UDP %u %s, boot_ctr=%u\n", UDP_PORT_TO_MASTER, s_udpStarted ? "OK" : "FALLO",
                g_bootCtr);
}

void lanLoop() {
#ifdef PINTUEV_INDIVIDUAL
  for (int i = 0; i < 8; i++) {
    const size_t n = loopback::pop(loopback::Dir::TO_MASTER, s_rxBuf, sizeof(s_rxBuf));
    if (n == 0) break;
    handlePacket(n, IPAddress(127, 0, 0, 1));
  }
#else
  if (!s_udpStarted) {
    if (WiFi.status() == WL_CONNECTED) s_udpStarted = s_udp.begin(UDP_PORT_TO_MASTER);
    return;
  }
  // Drena todos los paquetes pendientes (máx. 16 por vuelta para no acaparar el loop).
  for (int i = 0; i < 16; i++) {
    int sz = s_udp.parsePacket();
    if (sz <= 0) break;
    IPAddress from = s_udp.remoteIP();
    if (sz > (int)MAX_FRAME_SIZE) {
      s_udp.clear();
      continue;
    }
    int n = s_udp.read(s_rxBuf, sizeof(s_rxBuf));
    if (n > 0) handlePacket((size_t)n, from);
  }
#endif

  // CMD = estado deseado, idempotente: se reenvía a TODOS los slots, haya o
  // no sesión (sin sesión => authorize=0, session_id=0).
  if (since(s_lastCmdMs) >= CMD_INTERVAL_MS) {
    s_lastCmdMs = millis();
#ifdef PINTUEV_INDIVIDUAL
    for (uint8_t id = 1; id <= 1; id++) {
#else
    for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
#endif
      CmdPayload cmd;
      sessionsBuildCmd(id, cmd);
      sendFrame(id, MsgType::CMD, &cmd, sizeof(cmd));
    }
  }
}

}  // namespace master
