"""Stub mínimo de `network` (MicroPython) para permitir imports en CPython.
No implementa comportamiento real de red — ver stubs/README.md.
"""

STA_IF = 0
AP_IF = 1


class WLAN:
    def __init__(self, interface_id):
        self.interface_id = interface_id
        self._active = False
        self._connected = False

    def active(self, state=None):
        if state is not None:
            self._active = state
        return self._active

    def connect(self, ssid=None, password=None):
        self._connected = True

    def isconnected(self):
        return self._connected

    def config(self, *args, **kwargs):
        return None

    def ifconfig(self):
        return ("0.0.0.0", "255.255.255.0", "0.0.0.0", "0.0.0.0")
