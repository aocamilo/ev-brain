"""Stub mínimo de `espnow` (MicroPython) para permitir imports en CPython.
No implementa comportamiento real de radio — ver stubs/README.md.
Comportamiento simulado más completo vive en firmware/simulator/, no aquí.
"""


class ESPNow:
    def __init__(self):
        self._peers = {}
        self._active = False

    def active(self, state=None):
        if state is not None:
            self._active = state
        return self._active

    def add_peer(self, mac):
        self._peers[mac] = True

    def del_peer(self, mac):
        self._peers.pop(mac, None)

    def send(self, mac, msg, sync=True):
        return True

    def recv(self, timeout_ms=0):
        return None

    def irecv(self, timeout_ms=0):
        return None
