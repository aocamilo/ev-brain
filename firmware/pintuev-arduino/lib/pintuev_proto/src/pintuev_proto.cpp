#include "pintuev_proto.h"

#include <string.h>

#include "mbedtls/md.h"

namespace pintuev {

static void hmacTruncated(const uint8_t key[LAN_KEY_SIZE], const uint8_t* data, size_t len, uint8_t out[HMAC_SIZE]) {
  uint8_t full[32];
  const mbedtls_md_info_t* info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  mbedtls_md_hmac(info, key, LAN_KEY_SIZE, data, len, full);
  memcpy(out, full, HMAC_SIZE);
}

static bool constantTimeEqual(const uint8_t* a, const uint8_t* b, size_t n) {
  uint8_t diff = 0;
  for (size_t i = 0; i < n; i++) diff |= a[i] ^ b[i];
  return diff == 0;
}

size_t encodeFrame(const uint8_t lanKey[LAN_KEY_SIZE], MsgType type, uint8_t srcId, uint8_t dstId,
                   uint16_t bootCtr, uint32_t seq, const void* payload, uint16_t payloadLen,
                   uint8_t* out, size_t outCap) {
  const size_t total = sizeof(Header) + payloadLen + HMAC_SIZE;
  if (total > outCap || total > MAX_FRAME_SIZE) return 0;

  Header h{};
  h.magic = PROTO_MAGIC;
  h.ver = PROTO_VERSION;
  h.type = static_cast<uint8_t>(type);
  h.src_id = srcId;
  h.dst_id = dstId;
  h.boot_ctr = bootCtr;
  h.seq = seq;
  h.payload_len = payloadLen;
  h.reserved = 0;

  memcpy(out, &h, sizeof(Header));
  if (payloadLen) memcpy(out + sizeof(Header), payload, payloadLen);
  hmacTruncated(lanKey, out, sizeof(Header) + payloadLen, out + sizeof(Header) + payloadLen);
  return total;
}

DecodeResult decodeFrame(const uint8_t lanKey[LAN_KEY_SIZE], const uint8_t* frame, size_t len,
                         Header& hdr, const uint8_t*& payload) {
  if (len < sizeof(Header) + HMAC_SIZE) return DecodeResult::TOO_SHORT;
  memcpy(&hdr, frame, sizeof(Header));
  if (hdr.magic != PROTO_MAGIC) return DecodeResult::BAD_MAGIC;
  if (hdr.ver != PROTO_VERSION) return DecodeResult::BAD_VERSION;
  if (sizeof(Header) + hdr.payload_len + HMAC_SIZE != len) return DecodeResult::BAD_LENGTH;

  uint8_t expected[HMAC_SIZE];
  hmacTruncated(lanKey, frame, sizeof(Header) + hdr.payload_len, expected);
  if (!constantTimeEqual(expected, frame + sizeof(Header) + hdr.payload_len, HMAC_SIZE)) {
    return DecodeResult::BAD_HMAC;
  }
  payload = frame + sizeof(Header);
  return DecodeResult::OK;
}

bool ReplayGuard::checkAndRecord(uint8_t srcId, uint16_t bootCtr, uint32_t seq) {
  Last& l = last_[srcId];
  if (l.seen) {
    if (bootCtr < l.boot) return false;
    if (bootCtr == l.boot && seq <= l.seq) return false;
  }
  l.seen = true;
  l.boot = bootCtr;
  l.seq = seq;
  return true;
}

void ReplayGuard::reset(uint8_t srcId) { last_[srcId] = Last{}; }

const char* endReasonToString(EndReason r) {
  switch (r) {
    case EndReason::USER_STOPPED:  return "user_stopped";
    case EndReason::UNPLUGGED:     return "unplugged";
    case EndReason::QUOTA_REACHED: return "quota_reached";
    case EndReason::OVERCURRENT:   return "overcurrent";
    case EndReason::MASTER_LOST:   return "master_lost";
    case EndReason::AUTH_TIMEOUT:  return "auth_timeout";
    case EndReason::FAULT:         return "fault";
    case EndReason::NONE:
    default:                       return "unknown";
  }
}

const char* evseStateToString(EvseState s) {
  switch (s) {
    case EvseState::A_STANDBY:   return "standby";
    case EvseState::B_CONNECTED: return "connected";
    case EvseState::C_CHARGING:  return "charging";
    case EvseState::FAULT:       return "fault";
  }
  return "unknown";
}

static int hexNibble(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

bool parseHexKey(const char* hex, uint8_t out[LAN_KEY_SIZE]) {
  if (!hex || strlen(hex) != LAN_KEY_SIZE * 2) return false;
  for (size_t i = 0; i < LAN_KEY_SIZE; i++) {
    int hi = hexNibble(hex[2 * i]), lo = hexNibble(hex[2 * i + 1]);
    if (hi < 0 || lo < 0) return false;
    out[i] = static_cast<uint8_t>((hi << 4) | lo);
  }
  return true;
}

}  // namespace pintuev
