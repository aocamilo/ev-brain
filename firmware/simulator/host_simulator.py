"""Simulador de flota en el host: N cargadores virtuales hablando el protocolo
ESP-NOW real (tramas empaquetadas y firmadas de verdad, no llamadas directas a
métodos internos) contra una Central real (app/orchestrator.py). No requiere
hardware. Ver docs/80-plan-de-pruebas.md, fases 7 y 8.

Cada cargador virtual usa un `charger_id` (identidad lógica) distinto, aunque
en un despliegue real sobre una segunda ESP32 comparten una sola MAC física —
posible gracias a la identidad lógica desacoplada del transporte
(docs/adr/0004-identidad-logica-vs-mac.md).
"""

import struct
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "central"))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "common"))

from app.orchestrator import (  # noqa: E402
    _AUTH_GRANT_FMT,
    _JOIN_FMT,
    _PLUG_EVENT_FMT,
    _SET_LIMIT_FMT,
    _SET_LIMIT_ACK_FMT,
    _STOP_ACK_FMT,
    _TELEMETRY_FMT,
    Central,
)
from core.budget import BudgetCalculator  # noqa: E402
from proto.auth import compute_hmac  # noqa: E402
from proto.frames import Frame, MessageType, pack, pack_header_and_payload, unpack  # noqa: E402

TELEMETRY_INTERVAL_MS = 5_000
HEARTBEAT_INTERVAL_MS = 2_000
PLUG_DELAY_MS = 1_000


class SimulatedDownlink:
    """Puerto ESP-NOW simulado: la central envía aquí, el simulador reparte
    cada trama al VirtualCharger correspondiente en el mismo proceso."""

    def __init__(self):
        self.outbox = []  # (charger_id, frame_bytes) que la central envió
        self.broadcasts = []
        self.macs = {}

    def register_charger_mac(self, charger_id, mac):
        self.macs[charger_id] = mac

    def send(self, charger_id, frame_bytes):
        self.outbox.append((charger_id, frame_bytes))

    def broadcast(self, frame_bytes):
        self.broadcasts.append(frame_bytes)

    def poll(self):
        return []

    def set_channel(self, channel):
        pass


class AutoApprovingUplink:
    """Sustituto en memoria del servidor: autoriza toda solicitud de carga
    inmediatamente, con una cuota de energía grande. Publicaciones normales
    (telemetría, alarmas, etc) simplemente se registran."""

    def __init__(self, central_ref, quota_wh=1_000_000):
        self._central_ref = central_ref
        self._quota_wh = quota_wh
        self.published = []

    def connect(self):
        pass

    def is_connected(self):
        return True

    def publish(self, topic, payload, qos=0, retain=False):
        self.published.append((topic, payload))
        if topic.endswith("/server/auth/request"):
            data = _json_loads(payload)
            central = self._central_ref[0]
            session = central.sessions.get(data["charger_id"])
            cap = central._charger_caps.get(data["charger_id"])
            central.on_auth_response(
                charger_id=data["charger_id"],
                authorized=True,
                max_current_ma=cap or 16_000,
                quota_wh=self._quota_wh,
                now_ms=0,
            )

    def subscribe(self, topic, callback):
        pass

    def poll(self):
        pass


class ManualClock:
    def __init__(self):
        self._now_ms = 0

    def now_ms(self):
        return self._now_ms

    def sleep_ms(self, ms):
        self._now_ms += ms

    def set(self, now_ms):
        self._now_ms = now_ms


def _json_loads(payload):
    import json

    return json.loads(payload)


class VirtualCharger:
    def __init__(self, index, max_current_ma):
        self.index = index
        self.device_uid = bytes([(index >> 8) & 0xFF, index & 0xFF, 0, 0, 0, 0])
        self.mac = bytes([0xBE, 0xEF, 0, 0, (index >> 8) & 0xFF, index & 0xFF])
        self.max_current_ma = max_current_ma
        self.charger_id = None
        self.state = "BOOT"
        self.assigned_current_ma = 0
        self.energy_wh = 0
        self._seq = 0
        self._next_plug_ms = None
        self._next_heartbeat_ms = 0
        self._next_telemetry_ms = 0

    def _next_seq(self):
        self._seq += 1
        return self._seq

    def _build_frame(self, site_key, msg_type, dst_id, payload):
        src_id = self.charger_id if self.charger_id is not None else 0
        frame = Frame(type=msg_type, flags=0, src_id=src_id, dst_id=dst_id, seq=self._next_seq(), payload=payload)
        signed = pack_header_and_payload(frame)
        hmac_bytes = compute_hmac(site_key, signed)
        return pack(frame, hmac_bytes)

    def handle_incoming(self, site_key, frame, central, now_ms):
        if frame.type == MessageType.JOIN_ACK:
            charger_id, _site_hash = struct.unpack("<HI", frame.payload)
            self.charger_id = charger_id
            self.state = "JOINED"
            self._next_plug_ms = now_ms + PLUG_DELAY_MS
        elif frame.type == MessageType.SET_LIMIT:
            (requested_ma,) = struct.unpack(_SET_LIMIT_FMT, frame.payload)
            self.assigned_current_ma = requested_ma
            raw = self._build_frame(
                site_key, MessageType.SET_LIMIT_ACK, dst_id=0, payload=struct.pack(_SET_LIMIT_ACK_FMT, requested_ma)
            )
            central.handle_frame(self.mac, raw, now_ms)
        elif frame.type == MessageType.AUTH_GRANT:
            granted_ma, _quota_wh = struct.unpack(_AUTH_GRANT_FMT, frame.payload)
            self.assigned_current_ma = granted_ma
            self.state = "CHARGING"
            self._next_telemetry_ms = now_ms + TELEMETRY_INTERVAL_MS
        elif frame.type == MessageType.STOP:
            raw = self._build_frame(
                site_key, MessageType.STOP_ACK, dst_id=0, payload=struct.pack(_STOP_ACK_FMT, self.energy_wh)
            )
            central.handle_frame(self.mac, raw, now_ms)
            self.state = "STOPPED"

    def tick(self, site_key, central, now_ms):
        outgoing = []
        if self.state == "BOOT":
            payload = struct.pack(_JOIN_FMT, self.device_uid, 1)
            outgoing.append(self._build_frame(site_key, MessageType.JOIN, dst_id=0, payload=payload))
            self.state = "JOIN_SENT"
        elif self.state == "JOINED" and self._next_plug_ms is not None and now_ms >= self._next_plug_ms:
            payload = struct.pack(_PLUG_EVENT_FMT, 1)
            outgoing.append(self._build_frame(site_key, MessageType.PLUG_EVENT, dst_id=0, payload=payload))
            self.state = "PLUGGED"
        elif self.state == "PLUGGED":
            outgoing.append(self._build_frame(site_key, MessageType.AUTH_REQUEST, dst_id=0, payload=b""))
            self.state = "AUTH_REQUESTED"
        elif self.state == "CHARGING" and now_ms >= self._next_telemetry_ms:
            energy_delta_wh = round(self.assigned_current_ma / 1000 * (TELEMETRY_INTERVAL_MS / 3_600_000) * 230)
            self.energy_wh += energy_delta_wh
            payload = struct.pack(_TELEMETRY_FMT, self.assigned_current_ma, min(energy_delta_wh, 65535))
            outgoing.append(self._build_frame(site_key, MessageType.TELEMETRY, dst_id=0, payload=payload))
            self._next_telemetry_ms = now_ms + TELEMETRY_INTERVAL_MS

        for raw in outgoing:
            central.handle_frame(self.mac, raw, now_ms)


def run_scenario(num_chargers, budget_ma, duration_ms, tick_ms=200, site_key=b"simulator-site-key", site_id_hash=0x1234):
    downlink = SimulatedDownlink()
    storage = {}

    class DictStorage:
        def get(self, key, default=None):
            return storage.get(key, default)

        def set(self, key, value):
            storage[key] = value

    clock = ManualClock()
    budget = BudgetCalculator(
        configured_max_current_ma=budget_ma,
        site_capacity_ma=budget_ma,
        safety_factor=1.0,
        static_fallback_current_ma=budget_ma,
    )
    budget.report_substation(now_ms=0, non_ev_current_ma=0)

    central_ref = [None]
    uplink = AutoApprovingUplink(central_ref)
    central = Central(
        site_id="sim-site",
        site_key=site_key,
        site_id_hash=site_id_hash,
        downlink=downlink,
        uplink=uplink,
        storage=DictStorage(),
        clock=clock,
        budget_calculator=budget,
    )
    central_ref[0] = central

    chargers = [VirtualCharger(i, max_current_ma=16_000 + (i % 3) * 8_000) for i in range(num_chargers)]
    # Se enruta por MAC, no por charger_id: el charger_id recién se asigna al
    # procesar el propio JOIN_ACK, así que enrutar por charger_id dejaría sin
    # entrega justo ese primer mensaje (problema del huevo y la gallina). La
    # central real resuelve esto igual: registra MAC antes de responder.
    vc_by_mac = {vc.mac: vc for vc in chargers}

    stats = {"max_queue_len": 0, "committed_grants": 0, "rolled_back": 0}

    now_ms = 0
    while now_ms <= duration_ms:
        clock.set(now_ms)

        for vc in chargers:
            vc.tick(site_key, central, now_ms)

        for charger_id, raw in downlink.outbox:
            frame, _hmac = unpack(raw)
            mac = downlink.macs.get(charger_id)
            vc = vc_by_mac.get(mac)
            if vc is not None:
                vc.handle_incoming(site_key, frame, central, now_ms)
                if frame.type == MessageType.AUTH_GRANT:
                    stats["committed_grants"] += 1
        downlink.outbox.clear()

        central.tick_rebalance(now_ms)
        stats["max_queue_len"] = max(stats["max_queue_len"], len(central.queued_charger_ids()))

        now_ms += tick_ms

    stats["charging"] = sum(1 for vc in chargers if vc.state == "CHARGING")
    stats["stuck"] = sum(1 for vc in chargers if vc.state not in ("CHARGING", "STOPPED"))
    stats["registered"] = len(central.registry.active_ids())
    return stats


if __name__ == "__main__":
    result = run_scenario(num_chargers=60, budget_ma=200_000, duration_ms=60_000)
    print(result)
