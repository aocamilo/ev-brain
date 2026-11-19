#include "util.h"

#include <time.h>

namespace master {

static bool s_restartPending = false;
static uint32_t s_restartAt = 0;

bool timeSynced() { return time(nullptr) > 1704067200; }  // 2024-01-01

bool isoNow(char* out, size_t cap) {
  if (!timeSynced()) return false;
  time_t now = time(nullptr);
  struct tm tmv;
  gmtime_r(&now, &tmv);
  return strftime(out, cap, "%Y-%m-%dT%H:%M:%SZ", &tmv) > 0;
}

void bytesToHex(const uint8_t* in, size_t n, char* out) {
  static const char* digits = "0123456789abcdef";
  for (size_t i = 0; i < n; i++) {
    out[2 * i] = digits[in[i] >> 4];
    out[2 * i + 1] = digits[in[i] & 0x0F];
  }
  out[2 * n] = '\0';
}

void scheduleRestart(uint32_t delayMs) {
  s_restartPending = true;
  s_restartAt = millis() + delayMs;
}

void restartLoop() {
  if (s_restartPending && (int32_t)(millis() - s_restartAt) >= 0) {
    Serial.println("[SYS] Reiniciando...");
    Serial.flush();
    ESP.restart();
  }
}

}  // namespace master
