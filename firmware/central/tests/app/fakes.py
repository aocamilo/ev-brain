"""Dobles de prueba en memoria para los puertos, usados por tests/app/test_orchestrator.py.

No son los stubs de firmware/central/stubs/ (esos existen solo para permitir el
import de adapters/ en CPython). Estos fakes sí registran comportamiento, para
poder aserir sobre lo que el orquestador hizo.
"""


class FakeDownlink:
    def __init__(self):
        self.sent = []  # lista de (charger_id, frame_bytes)
        self.broadcasts = []
        self.macs = {}
        self.channel = None

    def register_charger_mac(self, charger_id, mac):
        self.macs[charger_id] = mac

    def send(self, charger_id, frame_bytes):
        self.sent.append((charger_id, frame_bytes))

    def broadcast(self, frame_bytes):
        self.broadcasts.append(frame_bytes)

    def poll(self):
        return []

    def set_channel(self, channel):
        self.channel = channel


class FakeUplink:
    def __init__(self):
        self.published = []  # lista de (topic, payload, qos, retain)
        self.subscriptions = {}
        self.connected = False

    def connect(self):
        self.connected = True

    def is_connected(self):
        return self.connected

    def publish(self, topic, payload, qos=0, retain=False):
        self.published.append((topic, payload, qos, retain))

    def subscribe(self, topic, callback):
        self.subscriptions[topic] = callback

    def poll(self):
        pass


class FakeStorage:
    def __init__(self, initial=None):
        self._data = dict(initial or {})

    def get(self, key, default=None):
        return self._data.get(key, default)

    def set(self, key, value):
        self._data[key] = value


class FakeClock:
    def __init__(self, now_ms=0):
        self._now_ms = now_ms

    def now_ms(self):
        return self._now_ms

    def sleep_ms(self, ms):
        self._now_ms += ms

    def advance(self, ms):
        self._now_ms += ms
