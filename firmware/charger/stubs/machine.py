"""Stub mínimo de `machine` (MicroPython) para permitir imports en CPython.
No implementa comportamiento real de hardware — ver stubs/README.md.
"""


class WDT:
    def __init__(self, *, timeout=5000):
        self.timeout = timeout

    def feed(self):
        pass


class Pin:
    IN = 0
    OUT = 1

    def __init__(self, *args, **kwargs):
        pass

    def value(self, *args):
        return 0


class ADC:
    ATTN_11DB = 3

    def __init__(self, pin):
        self._pin = pin

    def atten(self, *args):
        pass

    def read_uv(self):
        return 0


class PWM:
    def __init__(self, pin, *, freq=1000, duty=0):
        self._pin = pin
        self._freq = freq
        self._duty = duty

    def freq(self, *args):
        if args:
            self._freq = args[0]
        return self._freq

    def duty(self, *args):
        if args:
            self._duty = args[0]
        return self._duty

    def deinit(self):
        pass


def unique_id():
    return b"\x00" * 6


def freq(*args):
    return 240_000_000


def reset():
    pass
