import struct

from app.charger import ChargerApp, CENTRAL_SRC_ID
from core.cp_state import State as CpState
from core.duty import I_MIN_MA, PWM_SUSPEND_DUTY, ma_to_duty
from core.failsafe import CUT_TIMEOUT_MS, DEGRADE_TIMEOUT_MS
from core.session import State as SessionState
from proto.auth import compute_hmac
from proto.frames import Frame, MessageType, pack, pack_header_and_payload, unpack
from tests.app.fakes import FakeClock, FakePilot, FakeRadio, FakeStorage

SITE_KEY = b"test-site-key"
SITE_ID_HASH = 0xDEADBEEF
CENTRAL_MAC = b"\xaa\xaa\xaa\xaa\xaa\x01"
DEVICE_UID = b"\x01\x02\x03\x04\x05\x06"

_JOIN_ACK_FMT = "<HI"
_AUTH_GRANT_FMT = "<HI"
_AUTH_DENY_FMT = "<B"
_SET_LIMIT_FMT = "<H"
_STOP_FMT = "<B"
_BEACON_FMT = "<BI"


def build_frame(msg_type, src_id, dst_id, seq, payload, key=SITE_KEY):
    frame = Frame(type=msg_type, flags=0, src_id=src_id, dst_id=dst_id, seq=seq, payload=payload)
    signed = pack_header_and_payload(frame)
    hmac_bytes = compute_hmac(key, signed)
    return pack(frame, hmac_bytes)


def make_charger(now_ms=0):
    radio = FakeRadio()
    pilot = FakePilot()
    storage = FakeStorage()
    clock = FakeClock(now_ms=now_ms)
    app = ChargerApp(
        site_key=SITE_KEY,
        site_id_hash=SITE_ID_HASH,
        device_uid=DEVICE_UID,
        radio=radio,
        pilot=pilot,
        storage=storage,
        clock=clock,
    )
    return app, radio, pilot, storage, clock


def _beacon(seq=1, channel=6):
    return build_frame(MessageType.BEACON, src_id=CENTRAL_SRC_ID, dst_id=0xFFFF, seq=seq, payload=struct.pack(_BEACON_FMT, channel, SITE_ID_HASH))


def _joined_app(now_ms=0):
    app, radio, pilot, storage, clock = make_charger(now_ms=now_ms)
    app.handle_frame(CENTRAL_MAC, _beacon(seq=1), now_ms=now_ms)
    join_ack = build_frame(MessageType.JOIN_ACK, src_id=CENTRAL_SRC_ID, dst_id=0, seq=2, payload=struct.pack(_JOIN_ACK_FMT, 2, SITE_ID_HASH))
    app.handle_frame(CENTRAL_MAC, join_ack, now_ms=now_ms)
    return app, radio, pilot, storage, clock


def _plugged_app(now_ms=0):
    app, radio, pilot, storage, clock = _joined_app(now_ms=now_ms)
    pilot.voltage = 9.0  # estado B
    app.pilot_tick(now_ms=now_ms)
    return app, radio, pilot, storage, clock


def _charging_app(now_ms=0, granted_ma=16_000, seq_start=3):
    app, radio, pilot, storage, clock = _plugged_app(now_ms=now_ms)
    grant = build_frame(
        MessageType.AUTH_GRANT, src_id=CENTRAL_SRC_ID, dst_id=2, seq=seq_start,
        payload=struct.pack(_AUTH_GRANT_FMT, granted_ma, 5_000),
    )
    app.handle_frame(CENTRAL_MAC, grant, now_ms=now_ms)
    return app, radio, pilot, storage, clock


def test_valid_beacon_locks_channel_and_sends_join():
    app, radio, pilot, storage, clock = make_charger()

    app.handle_frame(CENTRAL_MAC, _beacon(channel=6), now_ms=0)

    assert radio.channel == 6
    assert radio.peers == [CENTRAL_MAC]
    assert len(radio.sent) == 1
    sent_frame, _ = unpack(radio.sent[0])
    assert sent_frame.type == MessageType.JOIN
    device_uid, _fw = struct.unpack("<6sH", sent_frame.payload)
    assert device_uid == DEVICE_UID


def test_beacon_with_wrong_site_hash_is_ignored():
    app, radio, pilot, storage, clock = make_charger()
    wrong_site = build_frame(MessageType.BEACON, src_id=CENTRAL_SRC_ID, dst_id=0xFFFF, seq=1, payload=struct.pack(_BEACON_FMT, 6, 0x11111111))

    app.handle_frame(CENTRAL_MAC, wrong_site, now_ms=0)

    assert radio.sent == []
    assert app.session.state == SessionState.BOOT


def test_frame_with_invalid_hmac_is_ignored():
    app, radio, pilot, storage, clock = make_charger()
    bad = build_frame(MessageType.BEACON, src_id=CENTRAL_SRC_ID, dst_id=0xFFFF, seq=1, payload=struct.pack(_BEACON_FMT, 6, SITE_ID_HASH), key=b"wrong-key")

    app.handle_frame(CENTRAL_MAC, bad, now_ms=0)

    assert radio.sent == []


def test_join_ack_stores_charger_id_and_moves_session_to_idle():
    app, radio, pilot, storage, clock = _joined_app()

    assert app.charger_id == 2
    assert storage.get("charger_id") == 2
    assert app.session.state == SessionState.IDLE


def test_cp_transition_a_to_b_sends_plug_event_and_moves_to_plugged():
    app, radio, pilot, storage, clock = _plugged_app()

    assert app.session.state == SessionState.PLUGGED
    sent_types = [unpack(f)[0].type for f in radio.sent]
    assert MessageType.PLUG_EVENT in sent_types
    plug_frame = next(unpack(f)[0] for f in radio.sent if unpack(f)[0].type == MessageType.PLUG_EVENT)
    (cp_state,) = struct.unpack("<B", plug_frame.payload)
    assert cp_state == 1


def test_auth_grant_moves_to_charging_and_applies_duty():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=16_000)

    assert app.session.state == SessionState.CHARGING
    assert pilot.duty == ma_to_duty(16_000)


def test_auth_grant_below_i_min_applies_suspend_duty():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=I_MIN_MA - 1)

    assert app.session.state == SessionState.CHARGING
    assert pilot.duty == PWM_SUSPEND_DUTY


def test_auth_deny_returns_to_plugged_and_suspends_duty():
    app, radio, pilot, storage, clock = _plugged_app()
    app.session.request_auth()
    deny = build_frame(MessageType.AUTH_DENY, src_id=CENTRAL_SRC_ID, dst_id=2, seq=3, payload=struct.pack(_AUTH_DENY_FMT, 1))

    app.handle_frame(CENTRAL_MAC, deny, now_ms=0)

    assert app.session.state == SessionState.PLUGGED
    assert pilot.duty == PWM_SUSPEND_DUTY


def test_cp_transition_to_c_while_charging_closes_relays():
    app, radio, pilot, storage, clock = _charging_app()

    pilot.voltage = 6.0  # empieza a solicitar C
    app.pilot_tick(now_ms=0)
    pilot.voltage = 6.0
    app.pilot_tick(now_ms=1101)  # pasa la ventana de estabilización

    assert pilot.relays_closed is True


def test_set_limit_applies_new_duty_and_sends_ack_and_telemetry():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=16_000, seq_start=3)
    set_limit = build_frame(MessageType.SET_LIMIT, src_id=CENTRAL_SRC_ID, dst_id=2, seq=4, payload=struct.pack(_SET_LIMIT_FMT, 10_000))

    app.handle_frame(CENTRAL_MAC, set_limit, now_ms=100)

    assert pilot.duty == ma_to_duty(10_000)
    sent_frames = [unpack(f)[0] for f in radio.sent]
    ack = next(f for f in sent_frames if f.type == MessageType.SET_LIMIT_ACK)
    (applied_ma,) = struct.unpack("<H", ack.payload)
    assert abs(applied_ma - 10_000) < 100
    telemetry_frames = [f for f in sent_frames if f.type == MessageType.TELEMETRY]
    assert len(telemetry_frames) >= 1


def test_stop_opens_relays_suspends_duty_and_sends_stop_ack():
    app, radio, pilot, storage, clock = _charging_app()
    stop = build_frame(MessageType.STOP, src_id=CENTRAL_SRC_ID, dst_id=2, seq=4, payload=struct.pack(_STOP_FMT, 1))

    app.handle_frame(CENTRAL_MAC, stop, now_ms=0)

    assert app.session.state == SessionState.PLUGGED
    assert pilot.relays_closed is False
    assert pilot.duty == PWM_SUSPEND_DUTY
    sent_types = [unpack(f)[0].type for f in radio.sent]
    assert MessageType.STOP_ACK in sent_types


def test_physical_unplug_while_charging_cuts_immediately_without_waiting_for_central():
    app, radio, pilot, storage, clock = _charging_app()

    pilot.voltage = 10.5  # el cable se desconecta
    app.pilot_tick(now_ms=0)

    assert app.session.state == SessionState.IDLE
    assert pilot.relays_closed is False
    assert pilot.duty == PWM_SUSPEND_DUTY
    sent_types = [unpack(f)[0].type for f in radio.sent]
    assert MessageType.STOP_ACK in sent_types
    assert MessageType.PLUG_EVENT in sent_types


def test_failsafe_degrades_to_i_min_after_ten_seconds_without_messages():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=16_000)

    app.failsafe_tick(now_ms=DEGRADE_TIMEOUT_MS)

    assert pilot.duty == ma_to_duty(I_MIN_MA)


def test_failsafe_cuts_after_thirty_seconds_without_messages():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=16_000)
    pilot.voltage = 6.0
    app.pilot_tick(now_ms=0)
    pilot.voltage = 6.0
    app.pilot_tick(now_ms=1101)
    assert pilot.relays_closed is True

    app.failsafe_tick(now_ms=CUT_TIMEOUT_MS)

    assert pilot.relays_closed is False
    assert pilot.duty == PWM_SUSPEND_DUTY


def test_replayed_frame_is_ignored():
    app, radio, pilot, storage, clock = _plugged_app()
    grant = build_frame(MessageType.AUTH_GRANT, src_id=CENTRAL_SRC_ID, dst_id=2, seq=3, payload=struct.pack(_AUTH_GRANT_FMT, 16_000, 5_000))

    app.handle_frame(CENTRAL_MAC, grant, now_ms=0)
    duty_after_first = pilot.duty
    pilot.duty = None  # para detectar si el replay lo vuelve a tocar
    app.handle_frame(CENTRAL_MAC, grant, now_ms=100)  # mismo seq=3

    assert duty_after_first == ma_to_duty(16_000)
    assert pilot.duty is None  # el replay no volvió a aplicar nada


def test_heartbeat_tick_sends_heartbeat_while_plugged():
    app, radio, pilot, storage, clock = _plugged_app()

    app.heartbeat_tick(now_ms=0)

    sent_types = [unpack(f)[0].type for f in radio.sent]
    assert MessageType.HEARTBEAT in sent_types


def test_heartbeat_tick_sends_nothing_while_idle():
    app, radio, pilot, storage, clock = _joined_app()
    radio.sent.clear()

    app.heartbeat_tick(now_ms=0)

    assert radio.sent == []


def test_telemetry_tick_sends_current_offered_while_charging():
    app, radio, pilot, storage, clock = _charging_app(granted_ma=16_000)
    radio.sent.clear()

    app.telemetry_tick(now_ms=0)

    sent_frames = [unpack(f)[0] for f in radio.sent]
    telemetry = next(f for f in sent_frames if f.type == MessageType.TELEMETRY)
    current_ma, energy_wh_delta = struct.unpack("<HH", telemetry.payload)
    assert abs(current_ma - 16_000) < 100
    assert energy_wh_delta == 0  # sin sensor de energía, ver docs/12-firmware-cargador.md


class _StrictPilot:
    """Doble que implementa únicamente el contrato de ports/pilot.py -- sin
    el atributo `.duty` que FakePilot expone por conveniencia de aserción.
    Regresión de un bug real encontrado en hardware: app/charger.py leía
    `self._pilot.duty` (que solo existe en el fake, no en PilotPort ni en el
    adaptador real CpPilot), y crasheaba con AttributeError en
    heartbeat_tick/telemetry_tick apenas se autorizaba una carga real.
    """

    def read_voltage(self):
        return 10.5

    def set_duty(self, duty):
        pass

    def set_relays(self, closed):
        pass


def test_telemetry_tick_does_not_read_pilot_state_back():
    app, radio, pilot, storage, clock = _plugged_app()
    app._pilot = _StrictPilot()
    grant = build_frame(MessageType.AUTH_GRANT, src_id=CENTRAL_SRC_ID, dst_id=2, seq=3, payload=struct.pack(_AUTH_GRANT_FMT, 16_000, 5_000))
    app.handle_frame(CENTRAL_MAC, grant, now_ms=0)

    app.telemetry_tick(now_ms=0)
    app.heartbeat_tick(now_ms=0)
