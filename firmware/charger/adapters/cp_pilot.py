"""Adaptador real del Control Pilot: ADC (lectura), PWM (control) y relés
(potencia). Específico de MicroPython (`machine.ADC`/`machine.PWM`) -- no se
importa desde pytest sin los stubs de stubs/machine.py.

Calibración y pines heredados tal cual del sketch Arduino original
(legacy/cargador-basico.ino), verificados en hardware real: divisor
resistivo 10k/3.3k, caída de diodo ~0.6V, muestreo de pico durante 2.5ms
(2.5 ciclos del PWM de 1kHz del vehículo) tomando el percentil 80%-93% de
las muestras ordenadas -- la meseta alta de la onda, no el promedio (que
incluiría los flancos de bajada). Ver docs/80-plan-de-pruebas.md para el
spike de riesgo que confirmó que este muestreo reproduce en MicroPython lo
que medía el sketch Arduino.
"""

import time

import machine

from ports.pilot import PilotPort

PIN_CP_READ = 34  # ADC1_CH6, entrada pura
PIN_PWM = 18
PIN_RELAY_1 = 22
PIN_RELAY_2 = 23

PWM_FREQ_HZ = 1000
SAMPLE_WINDOW_US = 2500
MAX_SAMPLES = 150

R1_OHMS = 10_000.0
R2_OHMS = 3_300.0
FACTOR_DIVISOR = (R1_OHMS + R2_OHMS) / R2_OHMS  # ~4.0303
DIODE_DROP_V = 0.60

_PERCENTILE_LOW = 0.80
_PERCENTILE_HIGH = 0.93


class CpPilot(PilotPort):
    def __init__(self):
        self._adc = machine.ADC(machine.Pin(PIN_CP_READ))
        self._adc.atten(machine.ADC.ATTN_11DB)

        self._relay1 = machine.Pin(PIN_RELAY_1, machine.Pin.OUT)
        self._relay2 = machine.Pin(PIN_RELAY_2, machine.Pin.OUT)
        # Lógica inversa: HIGH = abierto (relé desenergizado), igual que el
        # sketch original. Abiertos por defecto al arrancar.
        self._relay1.value(1)
        self._relay2.value(1)

        self._pwm = machine.PWM(machine.Pin(PIN_PWM), freq=PWM_FREQ_HZ, duty=1023)

    def read_voltage(self):
        samples = []
        start_us = time.ticks_us()
        while time.ticks_diff(time.ticks_us(), start_us) < SAMPLE_WINDOW_US and len(samples) < MAX_SAMPLES:
            samples.append(self._adc.read_uv())

        if not samples:
            return 0.0

        samples.sort()
        count = len(samples)
        start_idx = int(count * _PERCENTILE_LOW)
        end_idx = int(count * _PERCENTILE_HIGH)
        if start_idx >= count:
            start_idx = count - 1
        if end_idx <= start_idx:
            end_idx = start_idx + 1
        end_idx = min(end_idx, count)

        peak_samples = samples[start_idx:end_idx]
        v_pin = (sum(peak_samples) / len(peak_samples)) / 1_000_000.0

        if v_pin < 0.05:
            return 0.0

        return v_pin * FACTOR_DIVISOR + DIODE_DROP_V

    def set_duty(self, duty):
        self._pwm.duty(duty)

    def set_relays(self, closed):
        value = 0 if closed else 1  # lógica inversa
        self._relay1.value(value)
        self._relay2.value(value)
