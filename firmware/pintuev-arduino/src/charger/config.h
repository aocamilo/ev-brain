// =========================================================================
// PINTU EV — Cargador (ESP32-S3 EVSE): constantes de hardware y de tiempo.
// Pines y calibración heredados SIN cambios de legacy/WALLESCLAVO2 (probados
// en la placa real).
// =========================================================================
#pragma once

#include <stdint.h>

#ifndef FW_VERSION
#define FW_VERSION "0.0.0-dev"
#endif

namespace cfg {

// --- Pines ---
constexpr int PIN_PWM           = 4;   // PWM Control Pilot (etapa directa, no inversora)
constexpr int PIN_RELE          = 5;   // Contactor, activo en LOW (LOW = cerrado)
constexpr int PIN_PZEM_RX       = 13;  // a TX del PZEM-004T
constexpr int PIN_PZEM_TX       = 14;  // a RX del PZEM-004T
#if defined(CONFIG_IDF_TARGET_ESP32S3)
constexpr int PIN_ADC_CP        = 8;   // ADC1_CH7, lectura Control Pilot
constexpr int PIN_SELECTOR_MODO = 9;   // INPUT_PULLUP: LOW = wallbox autónomo, HIGH = esclavo
constexpr int PIN_LED_RGB       = 48;  // WS2812 integrado
#else
// SOLO placas de prueba ESP32 clásica (env *-esp32): allí los GPIO 8/9 son de
// la flash interna y el 48 no existe. Los equipos reales son ESP32-S3.
constexpr int PIN_ADC_CP        = 34;  // ADC1_CH6 (solo entrada)
constexpr int PIN_SELECTOR_MODO = 27;  // INPUT_PULLUP
constexpr int PIN_LED_RGB       = 2;   // LED de la placa (no es RGB: el patrón no se verá)
#endif

// --- PWM J1772 / IEC 61851-1 ---
constexpr uint32_t PWM_FREQ_HZ = 1000;
constexpr uint8_t  PWM_RES_BITS = 10;
constexpr uint16_t PWM_MAX = 1023;     // 100% HIGH = +12V DC continuo (sin PWM)

// --- Calibración CP (legacy): v_cp = v_adc * 5.545 + 0.7, filtro 60/40 ---
constexpr float CP_GAIN   = 5.545f;
constexpr float CP_OFFSET = 0.7f;
constexpr uint32_t CP_SAMPLE_US = 2500;  // 2.5 ciclos de 1 kHz (única espera bloqueante del loop)

// --- Tiempos FSM (legacy) ---
constexpr uint32_t DEBOUNCE_MS     = 30;   // < 40 ms ante desconexión
constexpr uint32_t HANDSHAKE_B1_MS = 100;  // +9V DC antes de arrancar el PWM
constexpr uint32_t RELAY_DELAY_MS  = 100;  // estabilización en C antes de cerrar contactor

// --- Corriente ---
constexpr uint16_t MIN_CURRENT_DA        = 60;   // 6 A: por debajo no se ofrece energía (pausa)
constexpr uint16_t MAX_CURRENT_DA        = 480;  // 48 A: tope de la fórmula amps/0.6 en este equipo
constexpr uint16_t DEFAULT_HW_CAP_DA     = 320;  // 32 A, configurable en NVS ("hw_cap_da")
constexpr float    OC_REL_FACTOR         = 1.10f;
constexpr float    OC_REL_MARGIN_A       = 1.0f;
constexpr uint32_t OC_SUSTAIN_MS         = 2000;
constexpr float    OC_ABS_LIMIT_A        = 40.0f;  // corte inmediato
constexpr uint32_t OC_REF_HOLD_MS        = 5000;   // J1772: el EV tiene hasta 5 s para bajar tras reducir PWM

// --- Medición ---
constexpr uint32_t PZEM_POLL_MS        = 500;
constexpr uint32_t PZEM_TIMEOUT_MS     = 200;
constexpr uint8_t  PZEM_MAX_FAILS      = 3;     // fallos seguidos antes de declarar PZEM caído
constexpr float    ESTIMATE_GRID_V     = 220.0f; // respaldo si el PZEM está caído (legacy)
constexpr uint32_t ENERGY_PERSIST_MS   = 60000;

// --- Salud post-OTA (rollback) ---
constexpr uint32_t HEALTHY_AUTONOMOUS_MS = 60000;   // 60 s estables sin maestro requerido
constexpr uint32_t ROLLBACK_DEADLINE_MS  = 120000;  // si no está sano a los 120 s => rollback

constexpr uint8_t HISTORY_LEN = 10;

}  // namespace cfg
