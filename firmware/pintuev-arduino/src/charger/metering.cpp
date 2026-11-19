#include "metering.h"

#include "config.h"

namespace {
constexpr uint8_t PZEM_ADDR = 0xF8;     // dirección "general" (un solo PZEM en el bus)
constexpr uint8_t CMD_READ_INPUT = 0x04;
constexpr uint8_t REG_COUNT = 10;       // V, I(2), P(2), E(2), F, PF, alarma
constexpr size_t RESP_LEN = 5 + REG_COUNT * 2;  // addr, fn, len, datos, crc(2)

uint16_t modbusCrc(const uint8_t* d, size_t n) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < n; i++) {
    crc ^= d[i];
    for (int b = 0; b < 8; b++) crc = (crc & 1) ? (crc >> 1) ^ 0xA001 : crc >> 1;
  }
  return crc;
}

inline uint16_t reg16(const uint8_t* p) { return static_cast<uint16_t>((p[0] << 8) | p[1]); }
// Registros de 32 bits del PZEM: palabra baja primero, luego la alta.
inline uint32_t reg32(const uint8_t* p) { return static_cast<uint32_t>(reg16(p)) | (static_cast<uint32_t>(reg16(p + 2)) << 16); }
}  // namespace

void Metering::begin(HardwareSerial& port, int rxPin, int txPin, double totalWh) {
  port_ = &port;
  port_->begin(9600, SERIAL_8N1, rxPin, txPin);
  totalWh_ = totalWh;
}

void Metering::sendRequest() {
  while (port_->available()) port_->read();  // descarta basura previa
  uint8_t req[8] = {PZEM_ADDR, CMD_READ_INPUT, 0x00, 0x00, 0x00, REG_COUNT, 0, 0};
  uint16_t crc = modbusCrc(req, 6);
  req[6] = crc & 0xFF;
  req[7] = crc >> 8;
  port_->write(req, sizeof(req));  // 8 bytes: cabe en el buffer TX, no bloquea
  rxLen_ = 0;
  waiting_ = true;
}

bool Metering::parseResponse() {
  if (rx_[1] != CMD_READ_INPUT || rx_[2] != REG_COUNT * 2) return false;
  uint16_t crc = modbusCrc(rx_, RESP_LEN - 2);
  if (rx_[RESP_LEN - 2] != (crc & 0xFF) || rx_[RESP_LEN - 1] != (crc >> 8)) return false;
  const uint8_t* d = rx_ + 3;
  m_.voltage = reg16(d + 0) / 10.0f;
  m_.current = reg32(d + 2) / 1000.0f;
  m_.power = reg32(d + 6) / 10.0f;
  const uint32_t energyWh = reg32(d + 10);
  float pf = reg16(d + 16) / 100.0f;
  m_.pf = (pf >= 0.0f && pf <= 1.0f) ? pf : 0.0f;
  m_.pzemOk = true;
  m_.estimated = false;

  if (haveLastEnergy_ && energyWh >= lastEnergyWh_) {
    uint32_t delta = energyWh - lastEnergyWh_;
    if (delta < 5000) totalWh_ += delta;  // descarta saltos absurdos (legacy: < 5 kWh)
  }
  // Si el contador del PZEM retrocedió (reset del módulo) solo se resincroniza.
  lastEnergyWh_ = energyWh;
  haveLastEnergy_ = true;
  return true;
}

void Metering::onFail() {
  if (fails_ < 255) fails_++;
  if (fails_ >= cfg::PZEM_MAX_FAILS) {
    m_.pzemOk = false;
    // Al volver, resincroniza la base: evita contar dos veces la energía que
    // ya se estimó mientras estuvo caído.
    haveLastEnergy_ = false;
  }
}

void Metering::integrateEstimate(uint32_t nowMs, bool relayClosed, uint16_t offeredDa) {
  const uint32_t dt = lastEstimateMs_ ? nowMs - lastEstimateMs_ : 0;
  lastEstimateMs_ = nowMs;
  if (m_.pzemOk) return;
  if (relayClosed) {
    m_.estimated = true;
    m_.voltage = cfg::ESTIMATE_GRID_V;
    m_.current = offeredDa / 10.0f;
    m_.power = m_.voltage * m_.current;
    m_.pf = 0.98f;
    totalWh_ += m_.power * (dt / 3600000.0);
  } else {
    m_.estimated = false;
    m_.voltage = m_.current = m_.power = m_.pf = 0;
  }
}

void Metering::loop(uint32_t nowMs, bool relayClosed, uint16_t offeredDa) {
  if (!port_) return;

  if (waiting_) {
    while (port_->available() && rxLen_ < RESP_LEN) rx_[rxLen_++] = static_cast<uint8_t>(port_->read());
    if (rxLen_ >= RESP_LEN) {
      waiting_ = false;
      if (parseResponse()) fails_ = 0;
      else onFail();
    } else if (nowMs - requestMs_ > cfg::PZEM_TIMEOUT_MS) {
      waiting_ = false;
      onFail();
    }
  } else if (nowMs - lastPollMs_ >= cfg::PZEM_POLL_MS) {
    lastPollMs_ = nowMs;
    requestMs_ = nowMs;
    sendRequest();
  }

  integrateEstimate(nowMs, relayClosed, offeredDa);
}
