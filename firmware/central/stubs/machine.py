"""Stub mínimo de `machine` (MicroPython) para permitir imports en CPython.
No implementa comportamiento real de hardware — ver stubs/README.md.
"""


class WDT:
    def __init__(self, *, timeout=5000):
        self.timeout = timeout

    def feed(self):
        pass


class RTC:
    def datetime(self, *args):
        return (2026, 1, 1, 0, 0, 0, 0, 0)


class Pin:
    IN = 0
    OUT = 1

    def __init__(self, *args, **kwargs):
        pass

    def value(self, *args):
        return 0


def unique_id():
    return b"\x00" * 6


def freq(*args):
    return 240_000_000


def reset():
    pass
