"""Firmware MicroPython para una SEGUNDA ESP32 que emula N cargadores
virtuales por ESP-NOW real, cada uno con su propio `charger_id` (identidad
lógica) sobre la única MAC física de esta placa — posible gracias al
desacople identidad/transporte (docs/adr/0004-identidad-logica-vs-mac.md).

*** SIN VERIFICAR EN HARDWARE ***: en esta sesión solo había una ESP32
disponible (la Central). Este archivo replica la lógica de protocolo ya
validada en firmware/simulator/host_simulator.py (que sí corrió 104 veces
contra la Central real y encontró/corrigió 3 bugs reales), pero el envío por
radio real y el timing en MicroPython no se han probado. Antes de usarlo:
flashear MicroPython en la segunda placa, copiar firmware/central/{core,
ports,proto,adapters} y este archivo, y validar contra la Central real según
docs/80-plan-de-pruebas.md.

Uso: ajustar NUM_VIRTUAL_CHARGERS y correr como main.py en la segunda placa.
"""

import struct
import time

import asyncio
import espnow
import network

I_MIN_MA = 6_000
TELEMETRY_INTERVAL_MS = 5_000
PLUG_DELAY_MS = 1_000
NUM_VIRTUAL_CHARGERS = 20  # ajustar hasta 60 según la prueba de carga deseada

# --- formatos de payload: deben coincidir con app/orchestrator.py ---
_JOIN_FMT = "<6sH"
_PLUG_EVENT_FMT = "<B"
_SET_LIMIT_FMT = "<H"
_SET_LIMIT_ACK_FMT = "<H"
_AUTH_GRANT_FMT = "<HI"
_TELEMETRY_FMT = "<HH"
_STOP_ACK_FMT = "<I"

# tipos de mensaje (ver docs/10-protocolo-espnow.md)
JOIN, JOIN_ACK = 0x02, 0x03
PLUG_EVENT = 0x05
AUTH_REQUEST = 0x06
AUTH_GRANT = 0x07
SET_LIMIT, SET_LIMIT_ACK = 0x09, 0x0A
TELEMETRY = 0x0B
STOP, STOP_ACK = 0x0C, 0x0D

HEADER_FMT = "<BBBHHI"
HEADER_SIZE = 11
HMAC_SIZE = 8


def _hmac(key, data):
    import hashlib

    block = 64
    if len(key) > block:
        key = hashlib.sha256(key).digest()
    key = key + b"\x00" * (block - len(key))
    o_pad = bytes(b ^ 0x5C for b in key)
    i_pad = bytes(b ^ 0x36 for b in key)
    inner = hashlib.sha256(i_pad + data).digest()
    return hashlib.sha256(o_pad + inner).digest()[:HMAC_SIZE]


class VirtualChargerDevice:
    def __init__(self, index, site_key, central_mac, max_current_ma):
        self.index = index
        self.site_key = site_key
        self.central_mac = central_mac
        self.device_uid = bytes([(index >> 8) & 0xFF, index & 0xFF, 0, 0, 0, 0])
        self.max_current_ma = max_current_ma
        self.charger_id = None
        self.state = "BOOT"
        self.assigned_current_ma = 0
        self.energy_wh = 0
        self._seq = 0
        self._next_plug_ms = None
        self._next_telemetry_ms = 0

    def _next_seq(self):
        self._seq += 1
        return self._seq

    def _build(self, msg_type, payload):
        src_id = self.charger_id if self.charger_id is not None else 0
        header = struct.pack(HEADER_FMT, 1, msg_type, 0, src_id, 0, self._next_seq())
        signed = header + payload
        return signed + _hmac(self.site_key, signed)

    def handle_incoming(self, msg_type, payload, esp, now_ms):
        if msg_type == JOIN_ACK:
            self.charger_id, _site_hash = struct.unpack("<HI", payload)
            self.state = "JOINED"
            self._next_plug_ms = now_ms + PLUG_DELAY_MS
        elif msg_type == SET_LIMIT:
            (requested_ma,) = struct.unpack(_SET_LIMIT_FMT, payload)
            self.assigned_current_ma = requested_ma
            raw = self._build(SET_LIMIT_ACK, struct.pack(_SET_LIMIT_ACK_FMT, requested_ma))
            esp.send(self.central_mac, raw)
        elif msg_type == AUTH_GRANT:
            granted_ma, _quota_wh = struct.unpack(_AUTH_GRANT_FMT, payload)
            self.assigned_current_ma = granted_ma
            self.state = "CHARGING"
            self._next_telemetry_ms = now_ms + TELEMETRY_INTERVAL_MS
        elif msg_type == STOP:
            raw = self._build(STOP_ACK, struct.pack(_STOP_ACK_FMT, self.energy_wh))
            esp.send(self.central_mac, raw)
            self.state = "STOPPED"

    def tick(self, esp, now_ms):
        if self.state == "BOOT":
            payload = struct.pack(_JOIN_FMT, self.device_uid, 1)
            esp.send(self.central_mac, self._build(JOIN, payload))
            self.state = "JOIN_SENT"
        elif self.state == "JOINED" and self._next_plug_ms is not None and now_ms >= self._next_plug_ms:
            esp.send(self.central_mac, self._build(PLUG_EVENT, struct.pack(_PLUG_EVENT_FMT, 1)))
            self.state = "PLUGGED"
        elif self.state == "PLUGGED":
            esp.send(self.central_mac, self._build(AUTH_REQUEST, b""))
            self.state = "AUTH_REQUESTED"
        elif self.state == "CHARGING" and now_ms >= self._next_telemetry_ms:
            energy_delta_wh = round(self.assigned_current_ma / 1000 * (TELEMETRY_INTERVAL_MS / 3_600_000) * 230)
            self.energy_wh += energy_delta_wh
            payload = struct.pack(_TELEMETRY_FMT, self.assigned_current_ma, min(energy_delta_wh, 65535))
            esp.send(self.central_mac, self._build(TELEMETRY, payload))
            self._next_telemetry_ms = now_ms + TELEMETRY_INTERVAL_MS


async def run(site_key, central_mac, num_chargers=NUM_VIRTUAL_CHARGERS):
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    esp = espnow.ESPNow()
    esp.active(True)
    esp.add_peer(central_mac)

    chargers = [
        VirtualChargerDevice(i, site_key, central_mac, max_current_ma=16_000 + (i % 3) * 8_000)
        for i in range(num_chargers)
    ]

    async def tx_task():
        while True:
            now_ms = time.ticks_ms()
            for vc in chargers:
                vc.tick(esp, now_ms)
            await asyncio.sleep_ms(200)

    async def rx_task():
        while True:
            item = esp.recv(0)
            if item is not None:
                _mac, raw = item
                if raw is not None and len(raw) >= HEADER_SIZE + HMAC_SIZE:
                    _ver, msg_type, _flags, dst_id, _src_id, _seq = struct.unpack(HEADER_FMT, raw[:HEADER_SIZE])
                    payload = raw[HEADER_SIZE:-HMAC_SIZE]
                    now_ms = time.ticks_ms()
                    for vc in chargers:
                        if vc.charger_id == dst_id:
                            vc.handle_incoming(msg_type, payload, esp, now_ms)
                            break
            await asyncio.sleep_ms(20)

    await asyncio.gather(tx_task(), rx_task())


if __name__ == "__main__":
    # Ajustar site_key y central_mac antes de correr contra una Central real.
    SITE_KEY = b"simulator-site-key"
    CENTRAL_MAC = b"\x00\x00\x00\x00\x00\x00"  # TODO: MAC real de la ESP32 Central
    asyncio.run(run(SITE_KEY, CENTRAL_MAC))
