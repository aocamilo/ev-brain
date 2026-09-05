"""Central: cablea el dominio puro (core/) y el protocolo (proto/) con los
puertos (ESP-NOW, MQTT, storage, reloj). Ver docs/11-firmware-central.md.

Sin bloqueos: cada método `_tick`/`handle_*` se invoca desde las tareas
asyncio del orquestador de más alto nivel (ver main.py), pasando siempre
`now_ms` explícito — así el estado es testeable sin reloj real.
"""

import struct

try:
    import ujson as json
except ImportError:
    import json

from core.allocator import ChargerDemand, allocate
from core.quota import EnergyQuota
from core.rebalance import RebalancePlan
from core.registry import Registry
from core.session import ChargingSession, State
from proto.auth import ReplayGuard, compute_hmac, verify_hmac
from proto.frames import Frame, FrameError, MessageType, pack, pack_header_and_payload, unpack

CENTRAL_SRC_ID = 0
FIRST_CHARGER_ID = 2  # 0 = central, 1 = sub estación (reservados)

_JOIN_FMT = "<6sH"  # device_uid(6), fw_version(2)
_JOIN_ACK_FMT = "<HI"  # charger_id(2), site_id_hash(4)
_HEARTBEAT_FMT = "<BH"  # state(1), current_ma(2)
_PLUG_EVENT_FMT = "<B"  # cp_state(1)
_AUTH_GRANT_FMT = "<HI"  # max_current_ma(2), quota_wh(4)
_AUTH_DENY_FMT = "<B"  # reason(1)
_SET_LIMIT_FMT = "<H"  # max_current_ma(2)
_SET_LIMIT_ACK_FMT = "<H"  # applied_current_ma(2)
_TELEMETRY_FMT = "<HH"  # current_ma(2), energy_wh_delta(2)
_STOP_FMT = "<B"  # reason(1)
_STOP_ACK_FMT = "<I"  # total_energy_wh(4)
_SUBSTATION_FMT = "<HH"  # total_current_ma(2), voltage_dv(2)
_ALARM_FMT = "<BH"  # code(1), value(2)
_BEACON_FMT = "<BI"  # channel(1), site_id_hash(4)
_TELEMETRY_BATCH_ITEM_FMT = "<HHH"  # charger_id(2), current_ma(2), energy_wh_delta(2)
_TELEMETRY_BATCH_ITEM_SIZE = struct.calcsize(_TELEMETRY_BATCH_ITEM_FMT)


class Central:
    def __init__(self, site_id, site_key, site_id_hash, downlink, uplink, storage, clock, budget_calculator):
        self.site_id = site_id
        self.registry = Registry()
        self.sessions = {}  # charger_id -> ChargingSession
        self.quotas = {}  # charger_id -> EnergyQuota

        self._site_key = site_key
        self._site_id_hash = site_id_hash
        self._downlink = downlink
        self._uplink = uplink
        self._storage = storage
        self._clock = clock
        self._budget = budget_calculator

        self._replay_guard = ReplayGuard()
        self._out_seq = 0

        self._next_charger_id = storage.get("next_charger_id", FIRST_CHARGER_ID)
        self._device_uid_to_charger_id = storage.get("device_uid_to_charger_id", {})

        self._charger_caps = {}  # charger_id -> corriente máxima solicitada (mA)
        self._assigned_current_ma = {}  # charger_id -> corriente actualmente asignada (mA)
        self._pending_grants = {}  # charger_id -> (max_current_ma, quota_wh) en espera de commit
        self._active_plan = None
        self._queue = []

        self._telemetry_batch = {}

    # ---- entrada de tramas ESP-NOW -------------------------------------------------

    def handle_frame(self, mac, raw_bytes, now_ms):
        try:
            frame, hmac_bytes = unpack(raw_bytes)
        except FrameError:
            return
        signed = pack_header_and_payload(frame)
        if not verify_hmac(self._site_key, signed, hmac_bytes):
            return
        if frame.type != MessageType.JOIN:
            # el JOIN se acepta sin control de anti-replay: un dispositivo recién
            # encendido no tiene aún un contador seq coordinado con la central.
            if not self._replay_guard.check_and_record(frame.src_id, frame.seq):
                return
        handler_name = self._HANDLERS.get(frame.type)
        if handler_name is not None:
            getattr(self, handler_name)(frame, mac, now_ms)

    def _handle_join(self, frame, mac, now_ms):
        device_uid, _fw_version = struct.unpack(_JOIN_FMT, frame.payload)
        device_key = _hex(device_uid)
        charger_id = self._device_uid_to_charger_id.get(device_key)
        if charger_id is None:
            charger_id = self._next_charger_id
            self._next_charger_id += 1
            self._device_uid_to_charger_id[device_key] = charger_id
            self._storage.set("next_charger_id", self._next_charger_id)
            self._storage.set("device_uid_to_charger_id", self._device_uid_to_charger_id)

        if not self.registry.contains(charger_id):
            self.registry.add(charger_id)
        if charger_id not in self.sessions:
            self.sessions[charger_id] = ChargingSession(charger_id)
        self._downlink.register_charger_mac(charger_id, mac)

        payload = struct.pack(_JOIN_ACK_FMT, charger_id, self._site_id_hash)
        self._send(charger_id, MessageType.JOIN_ACK, payload)

    def _handle_heartbeat(self, frame, mac, now_ms):
        _state, current_ma = struct.unpack(_HEARTBEAT_FMT, frame.payload)
        if self.registry.contains(frame.src_id):
            self.registry.update_heartbeat(frame.src_id, now_ms, current_ma)

    def _handle_plug_event(self, frame, mac, now_ms):
        (cp_state,) = struct.unpack(_PLUG_EVENT_FMT, frame.payload)
        session = self.sessions.get(frame.src_id)
        if session is None:
            return
        if cp_state == 1 and session.state == State.IDLE:
            session.plug_event()

    def _handle_auth_request(self, frame, mac, now_ms):
        session = self.sessions.get(frame.src_id)
        if session is None or session.state != State.PLUGGED:
            return
        session.request_auth()
        topic = f"sites/{self.site_id}/server/auth/request"
        self._uplink.publish(topic, json.dumps({"charger_id": frame.src_id}), qos=1)

    def _handle_set_limit_ack(self, frame, mac, now_ms):
        struct.unpack(_SET_LIMIT_ACK_FMT, frame.payload)  # aplicada != pedida: no crítico aquí
        if self._active_plan is not None:
            self._active_plan.on_ack(frame.src_id, now_ms)

    def _handle_telemetry(self, frame, mac, now_ms):
        current_ma, energy_wh_delta = struct.unpack(_TELEMETRY_FMT, frame.payload)
        if self.registry.contains(frame.src_id):
            self.registry.update_heartbeat(frame.src_id, now_ms, current_ma)
        if self._active_plan is not None:
            self._active_plan.on_telemetry(frame.src_id, current_ma)
        self._telemetry_batch[frame.src_id] = (current_ma, energy_wh_delta)
        self._consume_quota(frame.src_id, energy_wh_delta)

    def _handle_stop_ack(self, frame, mac, now_ms):
        (total_energy_wh,) = struct.unpack(_STOP_ACK_FMT, frame.payload)
        charger_id = frame.src_id

        session = self.sessions.get(charger_id)
        if session is not None and session.state in (State.CHARGING, State.SUSPENDED):
            session.finish(reason="stopped")
        self._assigned_current_ma.pop(charger_id, None)
        self.quotas.pop(charger_id, None)

        topic = f"sites/{self.site_id}/central/sessions/events"
        payload = json.dumps({"charger_id": charger_id, "event": "finished", "total_energy_wh": total_energy_wh})
        self._uplink.publish(topic, payload, qos=1)

        # se liberó corriente: si había alguien esperando, es el momento de
        # intentarlo de nuevo con el presupuesto ahora disponible.
        if charger_id in self._queue:
            self._queue.remove(charger_id)
        self._advance_queue(now_ms)

    def _handle_substation_report(self, frame, mac, now_ms):
        total_current_ma, voltage_dv = struct.unpack(_SUBSTATION_FMT, frame.payload)
        self._budget.report_substation(now_ms, total_current_ma)
        topic = f"sites/{self.site_id}/central/substation"
        self._uplink.publish(topic, json.dumps({"total_current_ma": total_current_ma, "voltage_dv": voltage_dv}))

    def _handle_alarm(self, frame, mac, now_ms):
        code, value = struct.unpack(_ALARM_FMT, frame.payload)
        topic = f"sites/{self.site_id}/central/alarms"
        self._uplink.publish(topic, json.dumps({"code": code, "value": value}), qos=1)

    _HANDLERS = {
        MessageType.JOIN: "_handle_join",
        MessageType.HEARTBEAT: "_handle_heartbeat",
        MessageType.PLUG_EVENT: "_handle_plug_event",
        MessageType.AUTH_REQUEST: "_handle_auth_request",
        MessageType.SET_LIMIT_ACK: "_handle_set_limit_ack",
        MessageType.TELEMETRY: "_handle_telemetry",
        MessageType.STOP_ACK: "_handle_stop_ack",
        MessageType.SUBSTATION_REPORT: "_handle_substation_report",
        MessageType.ALARM: "_handle_alarm",
    }

    # ---- respuesta de autorización del servidor (vía uplink) -----------------------

    def on_auth_response(self, charger_id, authorized, max_current_ma, quota_wh, now_ms):
        session = self.sessions.get(charger_id)
        if authorized:
            self.request_charge(charger_id, max_current_ma, quota_wh, now_ms)
        else:
            if session is not None and session.state == State.PENDING_AUTH:
                session.deny()
            self._send(charger_id, MessageType.AUTH_DENY, struct.pack(_AUTH_DENY_FMT, 1))

    def on_stop_command(self, charger_id, reason_code):
        self._send(charger_id, MessageType.STOP, struct.pack(_STOP_FMT, reason_code))

    # ---- reparto: commit en dos fases ----------------------------------------------

    def request_charge(self, charger_id, max_current_ma, quota_wh, now_ms):
        self._pending_grants[charger_id] = (max_current_ma, quota_wh)
        self._charger_caps[charger_id] = max_current_ma
        self._try_start_rebalance(charger_id, now_ms)

    def _try_start_rebalance(self, requester_id, now_ms):
        if self._active_plan is not None:
            if requester_id not in self._queue:
                self._queue.append(requester_id)
            return

        max_current_ma, _quota_wh = self._pending_grants[requester_id]
        active_ids = [
            cid
            for cid in self.registry.active_ids()
            if cid != requester_id and self.sessions.get(cid) is not None and self.sessions[cid].state == State.CHARGING
        ]
        demands = [
            ChargerDemand(charger_id=cid, max_current_ma=self._charger_caps.get(cid, 0))
            for cid in active_ids
        ]
        demands.append(ChargerDemand(charger_id=requester_id, max_current_ma=max_current_ma))

        budget_ma = self._budget.available_ma(now_ms)
        result = allocate(budget_ma, demands)

        if requester_id in result.queued:
            if requester_id not in self._queue:
                self._queue.append(requester_id)
            return

        new_assigned = result.assigned
        reduced_limits = {
            cid: new_assigned[cid]
            for cid in active_ids
            if cid in new_assigned and new_assigned[cid] < self._assigned_current_ma.get(cid, new_assigned[cid])
        }
        previous_limits = {cid: self._assigned_current_ma[cid] for cid in reduced_limits}

        plan = RebalancePlan(
            reduced_limits=reduced_limits,
            previous_limits=previous_limits,
            requester_id=requester_id,
            requester_current_ma=new_assigned[requester_id],
            budget_ma=budget_ma,
            started_at_ms=now_ms,
        )
        self._active_plan = plan
        for cid, new_limit in reduced_limits.items():
            self._send(cid, MessageType.SET_LIMIT, struct.pack(_SET_LIMIT_FMT, new_limit))

    def tick_rebalance(self, now_ms):
        plan = self._active_plan
        if plan is None:
            return
        for cid in plan.chargers_needing_retry(now_ms):
            self._send(cid, MessageType.SET_LIMIT, struct.pack(_SET_LIMIT_FMT, plan.reduced_limits[cid]))

        outcome = plan.evaluate(now_ms)
        if outcome is None:
            return

        if outcome == "COMMITTED":
            self._commit_plan(plan, now_ms)
        else:
            self._rollback_plan(plan)
        self._active_plan = None
        self._advance_queue(now_ms)

    def _commit_plan(self, plan, now_ms):
        for cid, new_limit in plan.reduced_limits.items():
            self._assigned_current_ma[cid] = new_limit

        max_current_ma, quota_wh = self._pending_grants.pop(plan.requester_id)
        self._assigned_current_ma[plan.requester_id] = plan.requester_current_ma
        self.quotas[plan.requester_id] = EnergyQuota(granted_wh=quota_wh)

        session = self.sessions.get(plan.requester_id)
        if session is not None and session.state == State.PENDING_AUTH:
            session.authorize()
            session.start_charging()

        payload = struct.pack(_AUTH_GRANT_FMT, plan.requester_current_ma, quota_wh)
        self._send(plan.requester_id, MessageType.AUTH_GRANT, payload)

    def _rollback_plan(self, plan):
        for cid, old_limit in plan.previous_limits.items():
            self._send(cid, MessageType.SET_LIMIT, struct.pack(_SET_LIMIT_FMT, old_limit))
        # OJO: no se borra self._pending_grants[plan.requester_id] aquí. El
        # solicitante vuelve a la cola para reintentarse más tarde, y
        # _try_start_rebalance necesita que su (max_current_ma, quota_wh)
        # siga disponible para ese reintento — borrarlo lo deja huérfano en
        # la cola para siempre (bug real, encontrado por el simulador de
        # flota con 60 nodos: ver docs/80-plan-de-pruebas.md).
        if plan.requester_id not in self._queue:
            self._queue.append(plan.requester_id)

    def _advance_queue(self, now_ms):
        # Pase acotado: como mucho un intento por candidato actualmente en
        # cola. Si el presupuesto está saturado, cada intento fallido vuelve
        # a encolarse al final (ver _try_start_rebalance/_rollback_plan) — sin
        # este límite, la cola se recorrería sin fin en cuanto nadie más
        # quepa, en vez de simplemente devolver el control.
        attempts_left = len(self._queue)
        while self._active_plan is None and self._queue and attempts_left > 0:
            attempts_left -= 1
            next_id = self._queue.pop(0)
            if next_id in self._pending_grants:
                self._try_start_rebalance(next_id, now_ms)

    def queued_charger_ids(self):
        return list(self._queue)

    # ---- cuota de energía ------------------------------------------------------------

    def _consume_quota(self, charger_id, energy_wh_delta):
        quota = self.quotas.get(charger_id)
        if quota is None or energy_wh_delta <= 0 or quota.is_exhausted():
            return
        quota.consume(energy_wh_delta)
        if quota.is_exhausted():
            self._send(charger_id, MessageType.STOP, struct.pack(_STOP_FMT, 0))
            session = self.sessions.get(charger_id)
            if session is not None and session.state in (State.CHARGING, State.SUSPENDED):
                session.finish(reason="quota_exhausted")

    # ---- tareas periódicas ------------------------------------------------------------

    def beacon_tick(self, channel, now_ms):
        frame = Frame(
            type=MessageType.BEACON,
            flags=0,
            src_id=CENTRAL_SRC_ID,
            dst_id=0xFFFF,
            seq=self._next_out_seq(),
            payload=struct.pack(_BEACON_FMT, channel, self._site_id_hash),
        )
        signed = pack_header_and_payload(frame)
        hmac_bytes = compute_hmac(self._site_key, signed)
        self._downlink.broadcast(pack(frame, hmac_bytes))

    def telemetry_tick(self, now_ms):
        if not self._telemetry_batch:
            return
        # Binario en un solo buffer preasignado, no JSON: serializar hasta 60
        # lecturas como lista de dicts + json.dumps fragmenta el heap de la
        # WROOM lo suficiente como para provocar MemoryError bajo carga
        # sostenida (encontrado en hardware real, ver docs/80-plan-de-pruebas.md).
        # Formato: count(u16) + N * (charger_id(u16), current_ma(u16), energy_wh_delta(u16)).
        items = sorted(self._telemetry_batch.items())
        buf = bytearray(2 + _TELEMETRY_BATCH_ITEM_SIZE * len(items))
        struct.pack_into("<H", buf, 0, len(items))
        offset = 2
        for charger_id, (current_ma, energy_wh_delta) in items:
            struct.pack_into(_TELEMETRY_BATCH_ITEM_FMT, buf, offset, charger_id, current_ma, energy_wh_delta)
            offset += _TELEMETRY_BATCH_ITEM_SIZE
        topic = f"sites/{self.site_id}/central/telemetry/batch"
        self._uplink.publish(topic, bytes(buf), qos=0)
        self._telemetry_batch.clear()

    # ---- salida de tramas ESP-NOW ------------------------------------------------------

    def _send(self, dst_charger_id, msg_type, payload):
        frame = Frame(
            type=msg_type,
            flags=0,
            src_id=CENTRAL_SRC_ID,
            dst_id=dst_charger_id,
            seq=self._next_out_seq(),
            payload=payload,
        )
        signed = pack_header_and_payload(frame)
        hmac_bytes = compute_hmac(self._site_key, signed)
        self._downlink.send(dst_charger_id, pack(frame, hmac_bytes))

    def _next_out_seq(self):
        self._out_seq += 1
        return self._out_seq


def _hex(data):
    return "".join("{:02x}".format(b) for b in data)
