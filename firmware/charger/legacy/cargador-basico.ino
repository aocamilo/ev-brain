// =========================================================================
// FIRMWARE DE REFERENCIA (legacy) -- preservado tal cual, no se edita aquí.
//
// Este es el sketch Arduino que corría en la ESP32 del cargador antes de la
// migración a MicroPython (ver firmware/charger/ para el firmware nuevo).
// Es un EVSE J1772 autónomo standalone: no tiene ESP-NOW, no tiene ninguna
// comunicación con la Central -- controla el Control Pilot y los relés por
// su cuenta, sin esperar autorización externa.
//
// Se conserva como referencia de calibración real (umbrales de voltaje CP,
// factor del divisor resistivo, caída de diodo) para el puerto a
// MicroPython en firmware/charger/core/cp_state.py, y como registro de que
// el hardware (GPIO 34 lectura CP, GPIO 18 PWM, GPIO 22/23 relés) funciona.
//
// Ver docs/12-firmware-cargador.md para el contrato que el firmware nuevo
// debe cumplir, que este sketch NO cumple (no tiene comunicación con la
// central, autoriza carga por su cuenta, corriente fija en 30A).
// =========================================================================

// =========================================================================
//     CONTROLADOR EVSE J1772 - MUESTREO DE PICO DE ALTA PRECISIÓN (1 kHz)
//     CALIBRACIÓN: Estado A = 10.5V | Divisor: 10k / 3.3k | Diodo: ~0.6V
// =========================================================================

#include <Arduino.h>
#include <algorithm> // Requerido para std::sort

// --- CONFIGURACIÓN DE PINES ---
const int pinLecturaADC = 34; // Pin de lectura piloto CP (Entrada pura)
const int pinPWM        = 18; // Salida PWM hacia transistores Totem-Pole
const int pinRele1      = 22; // Relé Línea 1
const int pinRele2      = 23; // Relé Línea 2

// --- CONFIGURACIÓN PWM J1772 ---
const int PWM_FREQ  = 1000;   // 1 kHz estricto
const int PWM_RES   = 10;     // Resolución 10 bits (0-1023)
const int CANAL_PWM = 0;      // Canal PWM
const int dutyCycle30A = 512; // 50% ciclo de trabajo = 30 Amperios

// --- PARÁMETROS ELÉCTRICOS REALES (HARDWARE) ---
const float R1_OHMS        = 10000.0; // Resistencia a GND / divisor (10k)
const float R2_OHMS        = 3300.0;  // Resistencia a señal / divisor (3.3k)
const float FACTOR_DIVISOR = (R1_OHMS + R2_OHMS) / R2_OHMS; // ~4.0303
const float CAIDA_DIODO    = 0.60;    // Caída típica diodo de silicio (0.6V)

// --- UMBRALES DE ESTADO J1772 (Ajustados a escala 10.5V) ---
const float UMBRAL_A_A_B = 9.8; // Transición de A a B (Baja de 10.5V a ~9.0V)
const float UMBRAL_B_A_A = 10.0; // Transición de B a A (Sube a ~10.5V al desconectar)
const float UMBRAL_B_A_C = 7.5;  // Transición de B a C (Solicita carga ~6.0V)
const float UMBRAL_C_A_B = 7.8;  // Transición de C a B (Pausa carga)
const float UMBRAL_ERROR = 3.0;  // Corto a tierra

// --- MÁQUINA DE ESTADOS J1772 ---
enum EstadoEVSE {
  ESTADO_A,     // Desconectado (~10.5V)
  ESTADO_B,     // Conectado (~9.0V)
  ESTADO_C,     // Cargando (~6.0V)
  ESTADO_ERROR  // Fallo (< 3.0V)
};

EstadoEVSE estadoActual = ESTADO_A;

// --- VARIABLES DE CONTROL Y TIMING ---
unsigned long tiempoInicioTransicion = 0;
bool esperandoConfirmacion = false;
const unsigned long TIEMPO_ESTABILIZACION = 1000; // 1 segundo de histéresis temporal

unsigned long previoMillisSerial = 0;
const long intervaloSerial = 1000;

// Escritura PWM compatible con ESP32 Arduino Core v2.x y v3.x
void escribirPWM(int ciclo) {
  #if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
    ledcWrite(pinPWM, ciclo);
  #else
    ledcWrite(CANAL_PWM, ciclo);
  #endif
}

// =========================================================================
// FUNCIÓN DE LECTURA PICO DEL VOLTAJE PILOTO (FILTRO ESTADÍSTICO DE PWM)
// =========================================================================
float leerVoltajePilotoReal() {
  const int MAX_MUESTRAS = 150;
  uint32_t muestras[MAX_MUESTRAS];
  int cantidadMuestras = 0;

  // Muestrear durante 2.5 ms (2.5 ciclos completos de la onda PWM de 1 kHz)
  unsigned long tInicio = micros();
  while ((micros() - tInicio < 2500) && (cantidadMuestras < MAX_MUESTRAS)) {
    // Usa la calibración por hardware (eFuse) nativa del ESP32
    muestras[cantidadMuestras++] = analogReadMilliVolts(pinLecturaADC);
  }

  if (cantidadMuestras == 0) return 0.0;

  // Ordenar muestras de menor a mayor
  std::sort(muestras, muestras + cantidadMuestras);

  // Extraer la meseta alta del PWM (Percentil 80% al 93%)
  int idxInicio = cantidadMuestras * 0.80;
  int idxFin    = cantidadMuestras * 0.93;

  if (idxInicio >= cantidadMuestras) idxInicio = cantidadMuestras - 1;
  if (idxFin <= idxInicio) idxFin = idxInicio + 1;

  uint32_t sumaPicos = 0;
  int conteoPicos = 0;
  for (int i = idxInicio; i < idxFin && i < cantidadMuestras; i++) {
    sumaPicos += muestras[i];
    conteoPicos++;
  }

  // Voltaje promedio del pico leído en el pin del ESP32
  float vPinVolts = ((float)sumaPicos / conteoPicos) / 1000.0;

  // Umbral de apagado o señal nula
  if (vPinVolts < 0.05) {
    return 0.0;
  }

  // Reconstrucción del voltaje original CP antes del diodo y divisor
  float vDespuesDiodo = vPinVolts * FACTOR_DIVISOR;
  float vPilotoReal   = vDespuesDiodo + CAIDA_DIODO;

  return vPilotoReal;
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println(F("\n========================================="));
  Serial.println(F("    EVSE J1772 - MUESTREO PICO PRECISO   "));
  Serial.println(F("  CALIBRADO: ESTADO A = 10.5V | 10k/3.3k "));
  Serial.println(F("========================================="));

  // Configurar ADC con atenuación de 11dB (Rango completo ~0V - 2.6V/3.1V)
  pinMode(pinLecturaADC, INPUT);
  analogSetAttenuation(ADC_11db);

  // Configurar relés (Apagados por defecto, lógica inversa: HIGH = APAGADO)
  pinMode(pinRele1, OUTPUT);
  pinMode(pinRele2, OUTPUT);
  digitalWrite(pinRele1, HIGH);
  digitalWrite(pinRele2, HIGH);

  // Configurar PWM
  #if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 0)
    ledcAttach(pinPWM, PWM_FREQ, PWM_RES);
  #else
    ledcSetup(CANAL_PWM, PWM_FREQ, PWM_RES);
    ledcAttachPin(pinPWM, CANAL_PWM);
  #endif

  // Estado A inicial: +12V continuos (100% de Duty Cycle)
  escribirPWM(1023);
}

void loop() {
  // 1. Obtener voltaje de pico calibrado
  float vPiloto = leerVoltajePilotoReal();

  // 2. MÁQUINA DE ESTADOS
  switch (estadoActual) {

    case ESTADO_A:
      esperandoConfirmacion = false;
      if (vPiloto < UMBRAL_A_A_B) {
        estadoActual = ESTADO_B;
        escribirPWM(dutyCycle30A); // Iniciar PWM al 50%
        digitalWrite(pinRele1, HIGH);
        digitalWrite(pinRele2, HIGH);
      } else {
        escribirPWM(1023);
        digitalWrite(pinRele1, HIGH);
        digitalWrite(pinRele2, HIGH);
      }
      break;

    case ESTADO_B:
      if (vPiloto > UMBRAL_B_A_A) {
        estadoActual = ESTADO_A;
        esperandoConfirmacion = false;
      }
      else if (vPiloto < UMBRAL_B_A_C) {
        if (!esperandoConfirmacion) {
          esperandoConfirmacion = true;
          tiempoInicioTransicion = millis();
        } else if (millis() - tiempoInicioTransicion >= TIEMPO_ESTABILIZACION) {
          estadoActual = ESTADO_C;
          esperandoConfirmacion = false;
          // Activar relés de carga
          digitalWrite(pinRele1, LOW);
          digitalWrite(pinRele2, LOW);
        }
      }
      else {
        esperandoConfirmacion = false;
        escribirPWM(dutyCycle30A);
        digitalWrite(pinRele1, HIGH);
        digitalWrite(pinRele2, HIGH);
      }
      break;

    case ESTADO_C:
      if (vPiloto > UMBRAL_C_A_B) {
        if (!esperandoConfirmacion) {
          esperandoConfirmacion = true;
          tiempoInicioTransicion = millis();
        } else if (millis() - tiempoInicioTransicion >= TIEMPO_ESTABILIZACION) {
          estadoActual = ESTADO_B;
          esperandoConfirmacion = false;
          digitalWrite(pinRele1, HIGH);
          digitalWrite(pinRele2, HIGH);
        }
      }
      else if (vPiloto < UMBRAL_ERROR) {
        estadoActual = ESTADO_ERROR;
        esperandoConfirmacion = false;
        digitalWrite(pinRele1, HIGH);
        digitalWrite(pinRele2, HIGH);
        escribirPWM(1023);
      }
      else {
        esperandoConfirmacion = false;
        escribirPWM(dutyCycle30A);
        digitalWrite(pinRele1, LOW);
        digitalWrite(pinRele2, LOW);
      }
      break;

    case ESTADO_ERROR:
      esperandoConfirmacion = false;
      if (vPiloto > 3.5) {
        estadoActual = ESTADO_A;
      } else {
        digitalWrite(pinRele1, HIGH);
        digitalWrite(pinRele2, HIGH);
        escribirPWM(1023);
      }
      break;
  }

  // 3. TELEMETRÍA POR MONITOR SERIE
  unsigned long actualMillis = millis();
  if (actualMillis - previoMillisSerial >= intervaloSerial) {
    previoMillisSerial = actualMillis;

    Serial.print(F("Voltaje CP Pico: "));
    Serial.print(vPiloto, 2);
    Serial.print(F(" V | "));

    if (esperandoConfirmacion) Serial.print(F("[DEBOUNCING...] "));

    switch (estadoActual) {
      case ESTADO_A:
        Serial.println(F("[ESTADO A] Esperando vehículo..."));
        break;
      case ESTADO_B:
        Serial.println(F("[ESTADO B] Conectado - PWM Activo (30A)"));
        break;
      case ESTADO_C:
        Serial.println(F("[ESTADO C] CARGANDO (Relés cerrados)"));
        break;
      case ESTADO_ERROR:
        Serial.println(F("[⚠️ ERROR] Fallo o corto a tierra"));
        break;
    }
  }
}
