"""Prueba de carga en hardware real (no es un test de pytest: se corre EN la
ESP32 vía `mpremote`, no en el host). Ver docs/80-plan-de-pruebas.md, fase 8.

Instancia la Central real con el adaptador ESP-NOW real (adapters/espnow_downlink.py,
que sí ejercita asignación real de peers y transmisión real por radio, aunque
sin una segunda placa escuchando no hay ACK de vuelta) y 60 cargadores
sintéticos inyectados localmente vía handle_frame() con tramas empaquetadas y
firmadas de verdad — el mismo patrón que firmware/simulator/host_simulator.py,
pero corriendo en el intérprete MicroPython real con su asignador de memoria
real, no en CPython.

El tiempo se controla explícitamente (no se espera en tiempo real) para poder
simular varias horas de operación en unos pocos segundos reales, igual que el
simulador de host — la diferencia es que aquí gc.mem_free() refleja memoria
real del chip, no una aproximación.

Uso: `mpremote connect <puerto> run tests/hardware_load_test.py`
"""

import gc
import struct

from adapters.espnow_downlink import EspNowDownlink
from app.orchestrator import Central
from core.budget import BudgetCalculator
from core.rebalance import RebalancePlan
from proto.auth import compute_hmac
from proto.frames import Frame, MessageType, pack, pack_header_and_payload, unpack

NUM_CHARGERS = 60
SITE_KEY = b"hardware-load-test-key"
SITE_ID_HASH = 0x1234


class NullUplink:
    """No hay broker MQTT disponible en esta prueba (sin credenciales de
    WiFi/broker aprovisionadas todavía) — se registra lo publicado sin
    enviarlo de verdad, para no bloquear la prueba de memoria del resto del
    sistema en algo que no es lo que esta fase mide."""

    def __init__(self):
        self.published = 0

    def connect(self):
        pass

    def is_connected(self):
        return True

    def publish(self, topic, payload, qos=0, retain=False):
        self.published += 1

    def subscribe(self, topic, callback):
        pass

    def poll(self):
        pass


class DictStorage:
    def __init__(self):
        self._data = {}

    def get(self, key, default=None):
        return self._data.get(key, default)

    def set(self, key, value):
        self._data[key] = value


class ManualClock:
    def __init__(self):
        self._now_ms = 0

    def now_ms(self):
        return self._now_ms

    def sleep_ms(self, ms):
        self._now_ms += ms

    def set(self, now_ms):
        self._now_ms = now_ms


def make_mac(index):
    return bytes([0xCA, 0xFE, 0, 0, (index >> 8) & 0xFF, index & 0xFF])


def build_join(index):
    device_uid = bytes([(index >> 8) & 0xFF, index & 0xFF, 0, 0, 0, 0])
    payload = struct.pack("<6sH", device_uid, 1)
    frame = Frame(type=MessageType.JOIN, flags=0, src_id=0, dst_id=0, seq=1, payload=payload)
    signed = pack_header_and_payload(frame)
    return pack(frame, compute_hmac(SITE_KEY, signed))


def build_telemetry(charger_id, seq, current_ma, energy_wh_delta):
    payload = struct.pack("<HH", current_ma, energy_wh_delta)
    frame = Frame(type=MessageType.TELEMETRY, flags=0, src_id=charger_id, dst_id=0, seq=seq, payload=payload)
    signed = pack_header_and_payload(frame)
    return pack(frame, compute_hmac(SITE_KEY, signed))


def build_set_limit_ack(charger_id, seq, applied_ma):
    payload = struct.pack("<H", applied_ma)
    frame = Frame(type=MessageType.SET_LIMIT_ACK, flags=0, src_id=charger_id, dst_id=0, seq=seq, payload=payload)
    signed = pack_header_and_payload(frame)
    return pack(frame, compute_hmac(SITE_KEY, signed))


def run():
    gc.collect()
    heap_start = gc.mem_free()
    print("heap al inicio:", heap_start)

    downlink = EspNowDownlink()
    uplink = NullUplink()
    storage = DictStorage()
    clock = ManualClock()
    budget = BudgetCalculator(
        configured_max_current_ma=500_000,
        site_capacity_ma=500_000,
        safety_factor=1.0,
        static_fallback_current_ma=500_000,
    )
    budget.report_substation(now_ms=0, non_ev_current_ma=0)

    central = Central(
        site_id="hw-load-test",
        site_key=SITE_KEY,
        site_id_hash=SITE_ID_HASH,
        downlink=downlink,
        uplink=uplink,
        storage=storage,
        clock=clock,
        budget_calculator=budget,
    )

    now_ms = 0
    heap_min = heap_start

    # 1. registrar los 60 cargadores (JOIN real, MAC real por slot)
    for i in range(NUM_CHARGERS):
        raw = build_join(i)
        central.handle_frame(make_mac(i), raw, now_ms)
    gc.collect()
    print("heap tras 60 JOIN:", gc.mem_free(), "registrados:", len(central.registry.active_ids()))
    heap_min = min(heap_min, gc.mem_free())

    # 2. cada cargador pide carga (simula PLUGGED->PENDING_AUTH->request_charge,
    #    saltando el viaje real por MQTT ya que no hay broker en esta prueba)
    for charger_id in central.registry.active_ids():
        central.sessions[charger_id].plug_event()
        central.sessions[charger_id].request_auth()
        central.on_auth_response(
            charger_id=charger_id,
            authorized=True,
            max_current_ma=16_000,
            quota_wh=1_000_000,
            now_ms=now_ms,
        )

    # 3. correr ciclos de rebalanceo + telemetría durante ~2 horas de tiempo
    #    simulado (controlado explícitamente, no en tiempo real), confirmando
    #    cada SET_LIMIT con su ACK y reportando TELEMETRY periódicamente,
    #    igual que haría la flota real.
    seq_by_charger = {cid: 100 for cid in central.registry.active_ids()}
    TICK_MS = 200
    TOTAL_MS = 2 * 60 * 60 * 1000
    next_telemetry_ms = 0

    for step in range(TOTAL_MS // TICK_MS):
        now_ms += TICK_MS
        clock.set(now_ms)

        plan = central._active_plan
        if plan is not None:
            for cid in list(plan.reduced_limits.keys()):
                seq_by_charger[cid] += 1
                raw = build_set_limit_ack(cid, seq_by_charger[cid], plan.reduced_limits[cid])
                central.handle_frame(make_mac(cid - 2), raw, now_ms)

        if now_ms >= next_telemetry_ms:
            # Un cargador virtual real adopta el nuevo límite en cuanto
            # recibe SET_LIMIT (ver SET_LIMIT_ACK arriba) y lo refleja en su
            # siguiente TELEMETRY. Si aquí se reportara el valor viejo de
            # _assigned_current_ma (que solo se actualiza AL CONFIRMAR el
            # plan), nunca se podría demostrar cumplimiento y el plan jamás
            # comprometería — un ciclo imposible de resolver, no un problema
            # del sistema bajo prueba sino de esta simulación.
            reduced_now = plan.reduced_limits if plan is not None else {}
            for cid in central.registry.active_ids():
                seq_by_charger[cid] += 1
                current_ma = reduced_now.get(cid, central._assigned_current_ma.get(cid, 16_000))
                raw = build_telemetry(cid, seq_by_charger[cid], current_ma, energy_wh_delta=20)
                central.handle_frame(make_mac(cid - 2), raw, now_ms)
            central.telemetry_tick(now_ms)
            next_telemetry_ms = now_ms + 5_000

        central.tick_rebalance(now_ms)

        if step % 500 == 0:
            gc.collect()
            free = gc.mem_free()
            heap_min = min(heap_min, free)
            print(
                "t=", now_ms // 1000, "s",
                "heap=", free,
                "charging=", sum(1 for cid, s in central.sessions.items() if s.state == "CHARGING"),
                "queue=", len(central.queued_charger_ids()),
            )

    gc.collect()
    heap_end = gc.mem_free()
    print("--- resultado ---")
    print("heap inicial:", heap_start)
    print("heap minimo observado:", heap_min)
    print("heap final:", heap_end)
    print("cargando al final:", sum(1 for s in central.sessions.values() if s.state == "CHARGING"))
    print("en cola al final:", central.queued_charger_ids())


if __name__ == "__main__":
    run()
