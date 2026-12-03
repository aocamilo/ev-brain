// =========================================================================
// Medición de la acometida (red del conjunto/tienda) con PZEM-004T v3.0 en
// el maestro. Portado de legacy/MAESTROS3 (mismos pines y cableado):
//   L1: RX=16, TX=17 (Serial1) | L2: RX=18, TX=8 (Serial2) | L3: RX=13, TX=14 (Serial1, se alterna con L1)
//
// Modos (g_settings.gridLines):
//   0 = sin medidor (comportamiento anterior: presupuesto fijo del servidor)
//   2 = monofásico Colombia L1 + L2 (+ neutro)
//   3 = trifásico L1 + L2 + L3 (+ neutro)
//
// La lectura corre en una tarea FreeRTOS propia: un PZEM desconectado tarda
// ~100 ms por consulta en dar timeout y eso no puede frenar el loop (el CMD a
// los cargadores sale cada 250 ms). El resto del firmware solo copia el
// último snapshot (gridSnapshot) protegido por un spinlock.
//
// Con qué se usa: sessions.cpp calcula el presupuesto EV como
//   evActual + min_linea(capacidad_linea × factor − corriente_linea)
// (docs/50): ver sessionsBudgetMa().
// =========================================================================
#pragma once

#include <Arduino.h>

namespace master {

constexpr uint8_t GRID_MAX_LINES = 3;

struct GridLine {
  bool ok;        // la última consulta a ese PZEM respondió
  float v;        // tensión fase-neutro (V)
  float i;        // corriente (A)
  float w;        // potencia activa (W)
  float pf;       // factor de potencia
  float hz;       // frecuencia
  uint32_t atMs;  // millis() de la última lectura válida
};

struct GridSnapshot {
  uint8_t lines;  // 0, 2 o 3
  GridLine l[GRID_MAX_LINES];
  // true si TODAS las líneas configuradas tienen una lectura válida de hace
  // menos de GRID_STALE_MS. Si es false el presupuesto cae al fallback.
  bool fresh;
  float totalW;
  float totalVa;
  float maxLineA;  // corriente de la línea más cargada
};

void gridBegin();                     // arranca la tarea si gridLines != 0
void gridSetLines(uint8_t lines);     // 0/2/3: persiste y (re)arranca la lectura
bool gridEnabled();
void gridSnapshot(GridSnapshot& out); // copia del último estado (siempre segura)
const char* gridModeText(uint8_t lines);

}  // namespace master
