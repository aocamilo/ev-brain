"""Dobles de prueba en memoria para los puertos, usados por tests/app/test_charger.py.
Mismo patrón que firmware/central/tests/app/fakes.py.
"""


class FakeRadio:
    def __init__(self):
        self.sent = []  # lista de frame_bytes
        self.channel = None
        self.peers = []

    def set_channel(self, channel):
        self.channel = channel

    def add_peer(self, mac):
        self.peers.append(mac)

    def send(self, frame_bytes):
        self.sent.append(frame_bytes)

    def poll(self):
        return []


class FakePilot:
    def __init__(self):
        self.voltage = 10.5  # estado A por defecto
        self.duty = None
        self.relays_closed = False
        self.duty_history = []
        self.relay_history = []

    def read_voltage(self):
        return self.voltage

    def set_duty(self, duty):
        self.duty = duty
        self.duty_history.append(duty)

    def set_relays(self, closed):
        self.relays_closed = closed
        self.relay_history.append(closed)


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
