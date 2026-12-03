#include "lan_link.h"

#include <WiFi.h>
#include <WiFiUdp.h>

#include "pintuev_loopback.h"

using namespace pintuev;

static WiFiUDP udp;

void LanLink::begin(const ChargerConfig* cfg) {
  cfg_ = cfg;
  seq_ = 0;  // seq arranca en 0 en cada boot; boot_ctr ya se incrementó en NVS
  // Modo individual: el maestro corre en este mismo chip; mismas tramas v2
  // (HMAC + anti-replay) por un enlace en memoria en vez de UDP.
  internal_ = cfg->role == config_store::ROLE_INDIVIDUAL;
  if (internal_) {
    started_ = true;
    return;
  }
  started_ = udp.begin(UDP_PORT_TO_CHARGER) == 1;
  if (!started_) Serial.println("[LAN] ERROR: no se pudo abrir el puerto UDP");
}

void LanLink::poll(CmdHandler onCmd, OtaHandler onOta) {
  if (!started_) return;
  static uint8_t buf[MAX_FRAME_SIZE];
  for (int n = 0; n < 4; n++) {  // máximo 4 datagramas por vuelta del loop
    int len = 0;
    if (internal_) {
      len = static_cast<int>(loopback::pop(loopback::Dir::TO_CHARGER, buf, sizeof(buf)));
      if (len <= 0) return;
    } else {
      int size = udp.parsePacket();
      if (size <= 0) return;
      if (size > static_cast<int>(sizeof(buf))) {
        udp.clear();
        stats_.rxBadFrame++;
        continue;
      }
      len = udp.read(buf, sizeof(buf));
    }
    // Sin provisionar no hay clave con qué validar: se descarta todo.
    if (len <= 0 || !config_store::provisioned(*cfg_)) continue;

    Header h;
    const uint8_t* payload = nullptr;
    DecodeResult r = decodeFrame(cfg_->lanKey, buf, static_cast<size_t>(len), h, payload);
    if (r != DecodeResult::OK) {
      if (r == DecodeResult::BAD_HMAC) stats_.rxBadHmac++;
      else stats_.rxBadFrame++;
      continue;
    }
    if (h.src_id != ID_MASTER) {
      stats_.rxNotForMe++;
      continue;
    }

    const MsgType type = static_cast<MsgType>(h.type);
    bool forMe = false;
    size_t expected = 0;
    switch (type) {
      case MsgType::CMD:
        forMe = h.dst_id == cfg_->chargerId;  // el CMD es por cargador: nunca broadcast
        expected = sizeof(CmdPayload);
        break;
      case MsgType::OTA:
        forMe = h.dst_id == cfg_->chargerId || h.dst_id == ID_BROADCAST;
        expected = sizeof(OtaPayload);
        break;
      default:
        break;
    }
    if (!forMe) {
      stats_.rxNotForMe++;
      continue;
    }
    if (h.payload_len != expected) {
      stats_.rxBadFrame++;
      continue;
    }
    // Anti-replay DESPUÉS de autenticar y filtrar, para que una trama ajena
    // o malformada no consuma la ventana.
    if (!replay_.checkAndRecord(h.src_id, h.boot_ctr, h.seq)) {
      stats_.rxReplay++;
      continue;
    }
    stats_.rxOk++;

    if (type == MsgType::CMD) {
      CmdPayload c;
      memcpy(&c, payload, sizeof(c));
      if (onCmd) onCmd(c);
    } else {
      OtaPayload o;
      memcpy(&o, payload, sizeof(o));
      o.version[FW_VERSION_LEN - 1] = '\0';
      o.url[OTA_URL_LEN - 1] = '\0';
      if (onOta) onOta(o);
    }
  }
}

bool LanLink::send(MsgType type, const void* payload, uint16_t len) {
  if (!started_ || !config_store::provisioned(*cfg_)) return false;
  if (!internal_ && WiFi.status() != WL_CONNECTED) return false;
  uint8_t frame[MAX_FRAME_SIZE];
  size_t n = encodeFrame(cfg_->lanKey, type, cfg_->chargerId, ID_MASTER, cfg_->bootCtr, seq_++, payload, len,
                         frame, sizeof(frame));
  if (n == 0) {
    stats_.txFail++;
    return false;
  }
  bool ok = internal_ ? pintuev::loopback::push(pintuev::loopback::Dir::TO_MASTER, frame, n)
                      : (udp.beginPacket(WiFi.broadcastIP(), UDP_PORT_TO_MASTER) == 1 && udp.write(frame, n) == n &&
                         udp.endPacket() == 1);
  if (ok) stats_.tx++;
  else stats_.txFail++;
  return ok;
}

bool LanLink::sendTelemetry(const TelemetryPayload& t) {
  return send(MsgType::TELEMETRY, &t, sizeof(t));
}

bool LanLink::sendOtaStatus(const OtaStatusPayload& s) {
  return send(MsgType::OTA_STATUS, &s, sizeof(s));
}
