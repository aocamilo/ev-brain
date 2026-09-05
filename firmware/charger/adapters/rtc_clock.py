"""Adaptador de reloj sobre `time.ticks_ms` de MicroPython. Mismo patrón que
firmware/central/adapters/rtc_clock.py.

Específico de MicroPython (ticks_ms/ticks_diff no existen en CPython) — no se
importa desde pytest.
"""

import time

from ports.clock import ClockPort


class RtcClock(ClockPort):
    def now_ms(self):
        return time.ticks_ms()

    def sleep_ms(self, ms):
        time.sleep_ms(ms)

    def elapsed_ms(self, since_ms):
        return time.ticks_diff(self.now_ms(), since_ms)
