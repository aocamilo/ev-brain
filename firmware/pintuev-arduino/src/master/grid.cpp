#include "grid.h"

#include <PZEM004Tv30.h>

#include "app_config.h"
#include "storage.h"
#include "util.h"

namespace master {

namespace {

constexpr int PIN_L1_RX = 16, PIN_L1_TX = 17;
constexpr int PIN_L2_RX = 18, PIN_L2_TX = 8;
constexpr int PIN_L3_RX = 13, PIN_L3_TX = 14;

portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;
GridSnapshot s_snap = {};
TaskHandle_t s_task = nullptr;
volatile uint8_t s_lines = 0;

// L1 y L3 comparten Serial1 (el S3 tiene 3 UART y la 0 es la consola): antes
// de leer una se reabre el puerto con sus pines, igual que en MAESTROS3.
PZEM004Tv30* s_pzem[GRID_MAX_LINES] = {nullptr, nullptr, nullptr};

void selectSerial1(int rx, int tx) {
  Serial1.end();
  Serial1.begin(9600, SERIAL_8N1, rx, tx);
}

void readLine(uint8_t idx) {
  if (idx == 0) selectSerial1(PIN_L1_RX, PIN_L1_TX);
  if (idx == 2) selectSerial1(PIN_L3_RX, PIN_L3_TX);
  PZEM004Tv30* p = s_pzem[idx];
  // La librería hace UNA consulta Modbus y cachea ~200 ms: los getters
  // siguientes salen de ese mismo registro.
  const float v = p->voltage();
  const float i = p->current();
  const float w = p->power();
  const float pf = p->pf();
  const float hz = p->frequency();
  const bool ok = !isnan(v) && !isnan(i) && !isnan(w) && v > 50.0f;

  portENTER_CRITICAL(&s_mux);
  GridLine& l = s_snap.l[idx];
  l.ok = ok;
  if (ok) {
    l.v = v;
    l.i = i;
    l.w = w;
    l.pf = isnan(pf) ? 0.0f : pf;
    l.hz = isnan(hz) ? 0.0f : hz;
    l.atMs = millis();
  }
  portEXIT_CRITICAL(&s_mux);
}

void gridTask(void*) {
  uint8_t idx = 0;
  for (;;) {
    const uint8_t lines = s_lines;
    if (lines == 0) {
      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }
    // Los UART/pines se tocan SOLO cuando el medidor se activa: con el
    // medidor apagado el maestro no configura nada en esos GPIO.
    if (!s_pzem[0]) {
      s_pzem[0] = new PZEM004Tv30(Serial1, PIN_L1_RX, PIN_L1_TX);
      s_pzem[1] = new PZEM004Tv30(Serial2, PIN_L2_RX, PIN_L2_TX);
      s_pzem[2] = new PZEM004Tv30(Serial1, PIN_L3_RX, PIN_L3_TX);
    }
    if (idx >= lines) idx = 0;
    readLine(idx);
    idx++;
    vTaskDelay(pdMS_TO_TICKS(GRID_READ_GAP_MS));
  }
}

}  // namespace

const char* gridModeText(uint8_t lines) {
  switch (lines) {
    case 2: return "monofasico_2l";
    case 3: return "trifasico";
    default: return "sin_medidor";
  }
}

// Los pines del medidor (GPIO 8, 13, 14, 16-18) son los de la ESP32-S3. En
// una ESP32 clásica el GPIO 8 es de la flash interna: tocarlo cuelga el chip.
#if defined(PINTUEV_INDIVIDUAL) || !defined(CONFIG_IDF_TARGET_ESP32S3)
#define GRID_UNAVAILABLE 1
#endif

void gridBegin() {
#ifdef GRID_UNAVAILABLE
  // Individual: Serial1 es del PZEM del propio cargador. Chip no S3: pines inválidos.
  s_lines = 0;
  return;
#endif
  s_lines = g_settings.gridLines;
  if (s_task) return;
  // Se crea siempre (barata cuando lines == 0) para poder activar el medidor
  // desde la web sin reiniciar. Prioridad baja, core 0 (el loop vive en el 1).
  xTaskCreatePinnedToCore(gridTask, "grid", 4096, nullptr, 1, &s_task, 0);
  Serial.printf("[GRID] Medidor de acometida: %s\n", gridModeText(s_lines));
}

void gridSetLines(uint8_t lines) {
  if (lines != 0 && lines != 2 && lines != 3) return;
#ifdef GRID_UNAVAILABLE
  if (lines != 0) {
    Serial.println("[GRID] No disponible en este equipo (individual o chip que no es ESP32-S3)");
    return;
  }
#endif
  g_settings.gridLines = lines;
  saveSettings();
  portENTER_CRITICAL(&s_mux);
  s_snap = {};
  portEXIT_CRITICAL(&s_mux);
  s_lines = lines;
  Serial.printf("[GRID] Medidor de acometida: %s\n", gridModeText(lines));
}

bool gridEnabled() { return s_lines != 0; }

void gridSnapshot(GridSnapshot& out) {
  portENTER_CRITICAL(&s_mux);
  out = s_snap;
  portEXIT_CRITICAL(&s_mux);
  out.lines = s_lines;
  out.fresh = out.lines > 0;
  out.totalW = out.totalVa = out.maxLineA = 0.0f;
  const uint32_t now = millis();
  for (uint8_t k = 0; k < GRID_MAX_LINES; k++) {
    GridLine& l = out.l[k];
    if (k >= out.lines) {
      l = {};
      continue;
    }
    const bool recent = l.atMs != 0 && (uint32_t)(now - l.atMs) < GRID_STALE_MS;
    if (!l.ok || !recent) {
      out.fresh = false;
      continue;
    }
    out.totalW += l.w;
    out.totalVa += l.v * l.i;
    if (l.i > out.maxLineA) out.maxLineA = l.i;
  }
}

}  // namespace master
