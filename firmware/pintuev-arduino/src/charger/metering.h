// =========================================================================
// Medición eléctrica PZEM-004T v3.0 (Modbus-RTU por Serial1) + contador de
// energía del equipo.
//
// A diferencia del legacy (librería PZEM004Tv30, que bloquea hasta 100 ms
// por lectura y mucho más si el PZEM no responde), aquí el sondeo es
// totalmente NO bloqueante: se envía la petición de 10 registros y en las
// vueltas siguientes se recogen los bytes que hayan llegado.
//
// Energía: el contador acumulado se lleva en Wh (double) a partir de los
// deltas del registro de energía del PZEM (1 Wh de resolución). Si el PZEM
// está caído y el relé cerrado, se estima con 220 V * corriente ofrecida
// (respaldo del legacy) y se marca TF_ESTIMATED.
// =========================================================================
#pragma once

#include <Arduino.h>

struct Measurements {
  bool pzemOk = false;
  bool estimated = false;  // valores V/I/P de respaldo, no medidos
  float voltage = 0;
  float current = 0;
  float power = 0;
  float pf = 0;
};

class Metering {
 public:
  void begin(HardwareSerial& port, int rxPin, int txPin, double totalWh);
  // relayClosed / offeredDa: para la estimación de respaldo.
  void loop(uint32_t nowMs, bool relayClosed, uint16_t offeredDa);

  const Measurements& m() const { return m_; }
  double totalWh() const { return totalWh_; }

 private:
  void sendRequest();
  bool parseResponse();
  void onFail();
  void integrateEstimate(uint32_t nowMs, bool relayClosed, uint16_t offeredDa);

  HardwareSerial* port_ = nullptr;
  Measurements m_;
  double totalWh_ = 0;

  bool waiting_ = false;
  uint32_t lastPollMs_ = 0;
  uint32_t requestMs_ = 0;
  uint8_t rx_[25] = {};
  size_t rxLen_ = 0;
  uint8_t fails_ = 0;

  bool haveLastEnergy_ = false;
  uint32_t lastEnergyWh_ = 0;
  uint32_t lastEstimateMs_ = 0;
};
