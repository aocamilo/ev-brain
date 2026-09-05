"""Cargador: cablea el dominio puro (core/) y el protocolo compartido
(proto/, en firmware/common/) con los puertos (radio, pilot, storage,
reloj). Ver docs/12-firmware-cargador.md y docs/10-protocolo-espnow.md.

Sin bloqueos: cada método `handle_frame`/`*_tick` se invoca desde las
tareas asyncio de main.py, pasando siempre `now_ms` explícito -- mismo
patrón que firmware/central/app/orchestrator.py, así el estado es testeable
sin reloj real ni radio real.

Telemetría sin sensor (decisión explícita, ver docs/12): `current_ma`
reportado es la corriente OFRECIDA (derivada del duty realmente aplicado),
nunca medida, y `energy_wh_delta` siempre 0. Consecuencias documentadas en
docs/12-firmware-cargador.md: el commit en dos fases de la central pierde su
verificación estricta de asentamiento, y ninguna sesión termina por cuota
agotada.
"""

import struct

from core.cp_state import CpStateClassifier
from core.cp_state import State as CpState
from core.duty import I_MIN_MA, PWM_SUSPEND_DUTY, duty_to_ma, ma_to_duty
from core.failsafe import FailsafeTimer, Level
from core.session import ChargerSession, InvalidTransitionError, State as SessionState
from proto.auth import ReplayGuard, compute_hmac, verify_hmac
from proto.frames import Frame, FrameError, MessageType, pack, pack_header_and_payload, unpack

CENTRAL_SRC_ID = 0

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
_BEACON_FMT = "<BI"  # channel(1), site_id_hash(4)

FW_VERSION = 1

# Ver docs/12-firmware-cargador.md: "Falla de lectura del sensor de
# corriente: corta y reporta ALARM (tipo a definir junto con el hardware)".
# No hay sensor de corriente todavía (ver módulo docstring), así que este
# código solo se usa para el corto a tierra / fallo de lectura del CP, que sí
# tenemos cómo detectar (ver core/cp_state.py::State.ERROR).
ALARM_CODE_CP_ERROR = 1


class ChargerApp:
    def __init__(self, site_key, site_id_hash, device_uid, radio, pilot, storage, clock):
        self.session = ChargerSession()
        self.cp = CpStateClassifier()
        self.failsafe = FailsafeTimer()

        self._site_key = site_key
        self._site_id_hash = site_id_hash
        self._device_uid = device_uid
        self._radio = radio
        self._pilot = pilot
        self._storage = storage
        self._clock = clock

        self.charger_id = storage.get("charger_id")
        self._out_seq = storage.get("seq", 0)
        self._replay_guard = ReplayGuard()

        self.channel_locked = False
        self._alarm_sent = False
        self._current_duty = PWM_SUSPEND_DUTY

    # ---- entrada de tramas ESP-NOW -------------------------------------------------

    def handle_frame(self, mac, raw_bytes, now_ms):
        try:
            frame, hmac_bytes = unpack(raw_bytes)
        except FrameError:
            return
        signed = pack_header_and_payload(frame)
        if not verify_hmac(self._site_key, signed, hmac_bytes):
            return
        if frame.src_id != CENTRAL_SRC_ID:
            return
        if not self._replay_guard.check_and_record(frame.src_id, frame.seq):
            return

        if frame.type == MessageType.BEACON:
            self._handle_beacon(frame, mac, now_ms)
            return

        self.failsafe.record_message(now_ms)
        handler_name = self._HANDLERS.get(frame.type)
        if handler_name is not None:
            getattr(self, handler_name)(frame, now_ms)

    def _handle_beacon(self, frame, mac, now_ms):
        channel, site_id_hash = struct.unpack(_BEACON_FMT, frame.payload)
        if site_id_hash != self._site_id_hash:
            return
        self.failsafe.record_message(now_ms)
        if self.channel_locked:
            return
        self.channel_locked = True
        self._radio.set_channel(channel)
        self._radio.add_peer(mac)
        self._send_join(now_ms)

    def _send_join(self, now_ms):
        payload = struct.pack(_JOIN_FMT, self._device_uid, FW_VERSION)
        self._send(MessageType.JOIN, payload)

    def _handle_join_ack(self, frame, now_ms):
        charger_id, site_id_hash = struct.unpack(_JOIN_ACK_FMT, frame.payload)
        if site_id_hash != self._site_id_hash:
            return
        self.charger_id = charger_id
        self._storage.set("charger_id", charger_id)
        if self.session.state == SessionState.BOOT:
            self.session.join_ack()

    def _handle_auth_grant(self, frame, now_ms):
        max_current_ma, quota_wh = struct.unpack(_AUTH_GRANT_FMT, frame.payload)
        try:
            self.session.grant(max_current_ma, quota_wh)
        except InvalidTransitionError:
            return
        self._apply_duty_for_current(max_current_ma)

    def _handle_auth_deny(self, frame, now_ms):
        struct.unpack(_AUTH_DENY_FMT, frame.payload)  # reason: sin uso hoy
        try:
            self.session.deny()
        except InvalidTransitionError:
            return
        self._suspend()

    def _handle_set_limit(self, frame, now_ms):
        (max_current_ma,) = struct.unpack(_SET_LIMIT_FMT, frame.payload)
        if self.session.state != SessionState.CHARGING:
            return
        self.session.granted_current_ma = max_current_ma
        applied_duty = self._apply_duty_for_current(max_current_ma)
        applied_ma = duty_to_ma(applied_duty) if applied_duty != PWM_SUSPEND_DUTY else 0
        self._send(MessageType.SET_LIMIT_ACK, struct.pack(_SET_LIMIT_ACK_FMT, applied_ma))
        # Enviar telemetría de inmediato, sin esperar al próximo tick de 5s:
        # la central verifica el asentamiento del rebalanceo contra la
        # telemetría más reciente dentro de una ventana de 6s
        # (firmware/central/core/rebalance.py SETTLE_MS) -- esperar al
        # siguiente tick periódico podría no alcanzar a caer dentro de esa
        # ventana. Ver docs/12-firmware-cargador.md.
        self._send_telemetry(applied_ma)

    def _handle_stop(self, frame, now_ms):
        struct.unpack(_STOP_FMT, frame.payload)  # reason: sin uso hoy
        if self.session.state != SessionState.CHARGING:
            return
        self.session.stop()
        self._suspend()
        self._send(MessageType.STOP_ACK, struct.pack(_STOP_ACK_FMT, 0))

    _HANDLERS = {
        MessageType.JOIN_ACK: "_handle_join_ack",
        MessageType.AUTH_GRANT: "_handle_auth_grant",
        MessageType.AUTH_DENY: "_handle_auth_deny",
        MessageType.SET_LIMIT: "_handle_set_limit",
        MessageType.STOP: "_handle_stop",
    }

    # ---- lectura del Control Pilot ---------------------------------------------------

    def pilot_tick(self, now_ms):
        voltage = self._pilot.read_voltage()
        previous_cp_state = self.cp.state
        new_cp_state = self.cp.update(voltage, now_ms)

        if previous_cp_state != CpState.B and new_cp_state == CpState.B:
            self._on_plugged(now_ms)
        elif previous_cp_state != CpState.A and new_cp_state == CpState.A:
            self._on_unplugged(now_ms)
        elif previous_cp_state != CpState.C and new_cp_state == CpState.C:
            if self.session.state == SessionState.CHARGING:
                self._pilot.set_relays(True)
        elif previous_cp_state == CpState.C and new_cp_state == CpState.B:
            self._pilot.set_relays(False)
        elif previous_cp_state != CpState.ERROR and new_cp_state == CpState.ERROR:
            self._on_cp_error(now_ms)

        if new_cp_state != CpState.ERROR:
            self._alarm_sent = False

    def _on_plugged(self, now_ms):
        if self.session.state != SessionState.IDLE:
            return
        self.session.plug()
        self._send(MessageType.PLUG_EVENT, struct.pack(_PLUG_EVENT_FMT, 1))

    def _on_unplugged(self, now_ms):
        was_charging = self.session.state == SessionState.CHARGING
        if self.session.state in (SessionState.PLUGGED, SessionState.AUTH_REQUESTED, SessionState.CHARGING):
            self.session.unplug()
        self._pilot.set_relays(False)
        self._suspend()
        if was_charging:
            # Corte iniciado localmente (cable desconectado), sin esperar
            # STOP de la central -- STOP_ACK es la única forma que el
            # protocolo ofrece de cerrar una sesión desde el lado del
            # cargador (ver docs/10-protocolo-espnow.md); la central lo
            # acepta igual sin exigir que haya mandado STOP primero
            # (firmware/central/app/orchestrator.py:_handle_stop_ack no
            # valida esto).
            self._send(MessageType.STOP_ACK, struct.pack(_STOP_ACK_FMT, 0))
        self._send(MessageType.PLUG_EVENT, struct.pack(_PLUG_EVENT_FMT, 0))

    def _on_cp_error(self, now_ms):
        self._pilot.set_relays(False)
        self._suspend()
        if not self._alarm_sent:
            self._send(MessageType.ALARM, struct.pack("<BH", ALARM_CODE_CP_ERROR, 0))
            self._alarm_sent = True

    # ---- aplicación de corriente al PWM ------------------------------------------------

    def _apply_duty_for_current(self, current_ma):
        duty = ma_to_duty(current_ma)
        if duty is None:
            duty = PWM_SUSPEND_DUTY
        self._pilot.set_duty(duty)
        self._current_duty = duty
        return duty

    def _suspend(self):
        self._pilot.set_duty(PWM_SUSPEND_DUTY)
        self._current_duty = PWM_SUSPEND_DUTY

    # ---- tareas periódicas ------------------------------------------------------------

    def heartbeat_tick(self, now_ms):
        if self.session.state in (SessionState.IDLE, SessionState.BOOT):
            return
        current_ma = duty_to_ma(self._current_duty) if self.session.state == SessionState.CHARGING else 0
        payload = struct.pack(_HEARTBEAT_FMT, 0, current_ma)
        self._send(MessageType.HEARTBEAT, payload)

    def telemetry_tick(self, now_ms):
        if self.session.state != SessionState.CHARGING:
            return
        current_ma = duty_to_ma(self._current_duty)
        self._send_telemetry(current_ma)

    def _send_telemetry(self, current_ma):
        # energy_wh_delta siempre 0: sin sensor de energía todavía, ver el
        # docstring de este módulo y docs/12-firmware-cargador.md.
        payload = struct.pack(_TELEMETRY_FMT, current_ma, 0)
        self._send(MessageType.TELEMETRY, payload)

    def failsafe_tick(self, now_ms):
        level = self.failsafe.level(now_ms)
        if level == Level.OK:
            return
        if level == Level.DEGRADE:
            if self.session.state == SessionState.CHARGING:
                self._apply_duty_for_current(I_MIN_MA)
            # Coincide deliberadamente con "5 beacons perdidos" (10s a 2s de
            # cadencia): si no hay señal de la central en 10s, tampoco hay
            # canal confiable -- se re-barren canales igual que en el arranque.
            self.channel_locked = False
            return
        # CUT: cortar de forma autónoma, sin esperar orden de la central.
        self._pilot.set_relays(False)
        self._suspend()
        if self.session.state == SessionState.CHARGING:
            try:
                self.session.stop()
            except InvalidTransitionError:
                pass

    # ---- salida de tramas ESP-NOW ------------------------------------------------------

    def _send(self, msg_type, payload):
        frame = Frame(
            type=msg_type,
            flags=0,
            src_id=self.charger_id or 0,
            dst_id=CENTRAL_SRC_ID,
            seq=self._next_out_seq(),
            payload=payload,
        )
        signed = pack_header_and_payload(frame)
        hmac_bytes = compute_hmac(self._site_key, signed)
        self._radio.send(pack(frame, hmac_bytes))

    def _next_out_seq(self):
        self._out_seq += 1
        self._storage.set("seq", self._out_seq)
        return self._out_seq
