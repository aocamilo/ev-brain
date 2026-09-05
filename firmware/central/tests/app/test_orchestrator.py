import struct

from app.orchestrator import Central
from core.budget import BudgetCalculator
from core.rebalance import RebalancePlan
from proto.auth import compute_hmac
from proto.frames import Frame, MessageType, pack, pack_header_and_payload, unpack
from tests.app.fakes import FakeClock, FakeDownlink, FakeStorage, FakeUplink

SITE_KEY = b"test-site-key"
SITE_ID_HASH = 0xDEADBEEF
MAC_A = b"\xaa\xaa\xaa\xaa\xaa\x01"
MAC_B = b"\xaa\xaa\xaa\xaa\xaa\x02"


def build_frame(msg_type, src_id, dst_id, seq, payload):
    frame = Frame(type=msg_type, flags=0, src_id=src_id, dst_id=dst_id, seq=seq, payload=payload)
    signed = pack_header_and_payload(frame)
    hmac_bytes = compute_hmac(SITE_KEY, signed)
    return pack(frame, hmac_bytes)


def make_central(now_ms=0, budget_ma=50_000):
    downlink = FakeDownlink()
    uplink = FakeUplink()
    storage = FakeStorage()
    clock = FakeClock(now_ms=now_ms)
    budget = BudgetCalculator(
        configured_max_current_ma=budget_ma,
        site_capacity_ma=budget_ma,
        safety_factor=1.0,
        static_fallback_current_ma=budget_ma,
    )
    budget.report_substation(now_ms=now_ms, non_ev_current_ma=0)
    central = Central(
        site_id="site-1",
        site_key=SITE_KEY,
        site_id_hash=SITE_ID_HASH,
        downlink=downlink,
        uplink=uplink,
        storage=storage,
        clock=clock,
        budget_calculator=budget,
    )
    return central, downlink, uplink, storage, clock


def test_join_from_new_device_assigns_a_charger_id_and_sends_join_ack():
    central, downlink, _, _, clock = make_central()
    payload = struct.pack("<6sH", b"\x01\x02\x03\x04\x05\x06", 1)
    frame = build_frame(MessageType.JOIN, src_id=0, dst_id=0, seq=1, payload=payload)

    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms())

    assert central.registry.active_ids() == [2]
    assert downlink.macs[2] == MAC_A
    sent_charger_id, sent_bytes = downlink.sent[0]
    assert sent_charger_id == 2
    sent_frame, _ = unpack(sent_bytes)
    assert sent_frame.type == MessageType.JOIN_ACK
    charger_id, site_hash = struct.unpack("<HI", sent_frame.payload)
    assert charger_id == 2
    assert site_hash == SITE_ID_HASH


def test_rejoin_from_the_same_device_uid_reuses_the_same_charger_id():
    central, downlink, _, _, clock = make_central()
    device_uid = b"\x01\x02\x03\x04\x05\x06"
    payload = struct.pack("<6sH", device_uid, 1)
    frame1 = build_frame(MessageType.JOIN, src_id=0, dst_id=0, seq=1, payload=payload)
    central.handle_frame(mac=MAC_A, raw_bytes=frame1, now_ms=clock.now_ms())

    frame2 = build_frame(MessageType.JOIN, src_id=2, dst_id=0, seq=2, payload=payload)
    central.handle_frame(mac=MAC_A, raw_bytes=frame2, now_ms=clock.now_ms())

    assert central.registry.active_ids() == [2]  # no se creó un segundo cargador


def test_frame_with_invalid_hmac_is_ignored():
    central, downlink, _, _, clock = make_central()
    frame = Frame(type=MessageType.JOIN, flags=0, src_id=0, dst_id=0, seq=1, payload=b"\x00" * 8)
    raw = pack(frame, hmac_bytes=b"\x00" * 8)  # hmac incorrecto

    central.handle_frame(mac=MAC_A, raw_bytes=raw, now_ms=clock.now_ms())

    assert central.registry.active_ids() == []
    assert downlink.sent == []


def test_replayed_sequence_is_ignored():
    central, downlink, _, _, clock = make_central()
    payload = struct.pack("<BH", 1, 6_000)
    _join(central, clock, charger_id_hint=2)
    frame = build_frame(MessageType.HEARTBEAT, src_id=2, dst_id=0, seq=5, payload=payload)

    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms())
    record_after_first = central.registry.get(2)
    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms() + 1000)  # mismo seq=5
    record_after_replay = central.registry.get(2)

    assert record_after_first.last_seen_ms == record_after_replay.last_seen_ms


def test_heartbeat_updates_registry_last_seen_and_measured_current():
    central, downlink, _, _, clock = make_central()
    _join(central, clock, charger_id_hint=2)
    payload = struct.pack("<BH", 1, 16_000)
    frame = build_frame(MessageType.HEARTBEAT, src_id=2, dst_id=0, seq=5, payload=payload)

    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=1234)

    record = central.registry.get(2)
    assert record.last_seen_ms == 1234
    assert record.measured_current_ma == 16_000


def test_plug_event_moves_session_from_idle_to_plugged():
    central, downlink, _, _, clock = make_central()
    _join(central, clock, charger_id_hint=2)
    payload = struct.pack("<B", 1)  # estado B: vehículo conectado
    frame = build_frame(MessageType.PLUG_EVENT, src_id=2, dst_id=0, seq=5, payload=payload)

    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms())

    assert central.sessions[2].state == "PLUGGED"


def test_request_charge_commits_and_sends_auth_grant_when_no_reduction_needed():
    central, downlink, _, _, clock = make_central(budget_ma=50_000)
    _join(central, clock, charger_id_hint=2)
    central.sessions[2].plug_event()
    central.sessions[2].request_auth()

    central.request_charge(charger_id=2, max_current_ma=16_000, quota_wh=5_000, now_ms=clock.now_ms())
    clock.advance(RebalancePlan.SETTLE_MS)
    central.tick_rebalance(now_ms=clock.now_ms())

    grants = [
        unpack(frame_bytes)[0]
        for cid, frame_bytes in downlink.sent
        if unpack(frame_bytes)[0].type == MessageType.AUTH_GRANT
    ]
    assert len(grants) == 1
    granted_current, granted_quota = struct.unpack("<HI", grants[0].payload)
    assert granted_current == 16_000
    assert granted_quota == 5_000
    assert central.sessions[2].state == "CHARGING"


def test_request_charge_queues_the_requester_when_budget_is_below_i_min():
    central, downlink, _, _, clock = make_central(budget_ma=5_000)  # por debajo de I_MIN (6_000)
    _join(central, clock, charger_id_hint=2)
    central.sessions[2].plug_event()
    central.sessions[2].request_auth()

    central.request_charge(charger_id=2, max_current_ma=16_000, quota_wh=5_000, now_ms=clock.now_ms())
    clock.advance(RebalancePlan.SETTLE_MS)
    central.tick_rebalance(now_ms=clock.now_ms())

    grants = [
        unpack(frame_bytes)[0]
        for cid, frame_bytes in downlink.sent
        if unpack(frame_bytes)[0].type == MessageType.AUTH_GRANT
    ]
    assert grants == []
    assert 2 in central.queued_charger_ids()


def test_advance_queue_tries_each_candidate_at_most_once_per_call():
    # con este presupuesto nadie cabe nunca (por debajo de I_MIN). Antes del
    # fix, _advance_queue solo intentaba UN candidato y se detenía para
    # siempre en cuanto ese candidato no conseguía cupo, dejando el resto de
    # la cola congelado sin que nada la volviera a intentar. Ahora debe
    # intentar cada candidato encolado como máximo una vez por llamada, sin
    # perderlos, duplicarlos, ni dejar un plan a medias.
    central, downlink, _, _, clock = make_central(budget_ma=3_000)
    _join(central, clock, charger_id_hint=2)
    _join(central, clock, charger_id_hint=3)
    central._pending_grants[2] = (16_000, 1_000)
    central._pending_grants[3] = (16_000, 1_000)
    central._queue = [2, 3]

    central._advance_queue(now_ms=0)

    assert sorted(central.queued_charger_ids()) == [2, 3]
    assert central._active_plan is None


def test_finishing_a_session_frees_capacity_for_the_next_queued_charger():
    central, downlink, _, _, clock = make_central(budget_ma=6_000)  # alcanza para uno solo, a I_MIN
    _join(central, clock, charger_id_hint=2)
    _join(central, clock, charger_id_hint=3)
    for cid in (2, 3):
        central.sessions[cid].plug_event()
        central.sessions[cid].request_auth()

    central.request_charge(charger_id=2, max_current_ma=16_000, quota_wh=1_000, now_ms=0)
    clock.advance(RebalancePlan.SETTLE_MS)
    central.tick_rebalance(now_ms=clock.now_ms())
    assert central.sessions[2].state == "CHARGING"

    central.request_charge(charger_id=3, max_current_ma=16_000, quota_wh=1_000, now_ms=clock.now_ms())
    assert 3 in central.queued_charger_ids()

    # cargador 2 termina y reporta STOP_ACK: debe liberar cupo y despertar la cola
    stop_ack_payload = struct.pack("<I", 5_000)
    frame = build_frame(MessageType.STOP_ACK, src_id=2, dst_id=0, seq=99, payload=stop_ack_payload)
    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms())

    assert 3 not in central.queued_charger_ids()
    clock.advance(RebalancePlan.SETTLE_MS)
    central.tick_rebalance(now_ms=clock.now_ms())
    assert central.sessions[3].state == "CHARGING"


def test_a_rolled_back_request_remains_retryable_from_the_queue():
    # Encontrado por el simulador de flota (firmware/simulator/host_simulator.py):
    # si el rollback borraba la entrada de _pending_grants del solicitante
    # pero igual lo reencolaba, _advance_queue nunca podía reintentarlo (exige
    # que _pending_grants tenga la entrada) y la solicitud desaparecía en
    # silencio -- ni AUTH_GRANT ni AUTH_DENY, la sesión quedaba PENDING_AUTH
    # para siempre.
    central, downlink, _, _, clock = make_central(budget_ma=16_000)
    _join(central, clock, charger_id_hint=2)
    _join(central, clock, charger_id_hint=3)
    for cid in (2, 3):
        central.sessions[cid].plug_event()
        central.sessions[cid].request_auth()

    central.request_charge(charger_id=2, max_current_ma=16_000, quota_wh=1_000, now_ms=0)
    clock.advance(RebalancePlan.SETTLE_MS)
    central.tick_rebalance(now_ms=clock.now_ms())
    assert central.sessions[2].state == "CHARGING"

    central.request_charge(charger_id=3, max_current_ma=16_000, quota_wh=1_000, now_ms=clock.now_ms())
    assert central._active_plan is not None  # reduce a 2 para hacerle sitio a 3

    # 2 nunca confirma el nuevo límite (SET_LIMIT_ACK): el plan debe expirar y hacer rollback
    clock.advance(RebalancePlan.ACK_TIMEOUT_MS * RebalancePlan.MAX_RETRIES + 1)
    central.tick_rebalance(now_ms=clock.now_ms())

    # la solicitud de 3 sigue viva tras el rollback: o bien quedó en cola, o
    # bien ya se está reintentando en un plan nuevo -- lo que NO puede pasar
    # es que se pierda silenciosamente (huérfana: ni en cola ni con plan).
    assert 3 in central.queued_charger_ids() or central._active_plan is not None
    assert 3 in central._pending_grants


def test_substation_report_feeds_the_budget_calculator():
    central, downlink, _, _, clock = make_central(budget_ma=50_000)
    payload = struct.pack("<HH", 20_000, 1200)
    frame = build_frame(MessageType.SUBSTATION_REPORT, src_id=1, dst_id=0, seq=1, payload=payload)

    central.handle_frame(mac=MAC_B, raw_bytes=frame, now_ms=5000)

    # con safety_factor=1.0 y site_capacity=50_000, budget = 50_000 - 20_000 = 30_000
    assert central._budget.available_ma(now_ms=5000) == 30_000


def test_beacon_tick_broadcasts_channel_and_site_id_hash():
    central, downlink, _, _, clock = make_central()

    central.beacon_tick(channel=6, now_ms=clock.now_ms())

    assert len(downlink.broadcasts) == 1
    frame, _ = unpack(downlink.broadcasts[0])
    assert frame.type == MessageType.BEACON
    channel, site_hash = struct.unpack("<BI", frame.payload)
    assert channel == 6
    assert site_hash == SITE_ID_HASH


def test_telemetry_tick_publishes_the_accumulated_batch_and_clears_it():
    # Empaquetado binario, no JSON: un json.dumps sobre una lista de dicts
    # por cada uno de hasta 60 cargadores fragmenta el heap de la WROOM lo
    # suficiente como para provocar MemoryError bajo carga sostenida —
    # encontrado en hardware real durante la prueba de carga de la fase 8
    # (ver docs/80-plan-de-pruebas.md). Formato: count(u16) + N * (charger_id(u16), current_ma(u16), energy_wh_delta(u16)).
    central, downlink, uplink, _, clock = make_central()
    _join(central, clock, charger_id_hint=2)
    payload = struct.pack("<HH", 16_000, 22)
    frame = build_frame(MessageType.TELEMETRY, src_id=2, dst_id=0, seq=1, payload=payload)
    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=1000)

    central.telemetry_tick(now_ms=1000)

    assert len(uplink.published) == 1
    topic, published_payload, qos, retain = uplink.published[0]
    assert topic == "sites/site-1/central/telemetry/batch"
    count = struct.unpack_from("<H", published_payload, 0)[0]
    charger_id, current_ma, energy_wh_delta = struct.unpack_from("<HHH", published_payload, 2)
    assert (count, charger_id, current_ma, energy_wh_delta) == (1, 2, 16_000, 22)
    assert len(published_payload) == 2 + count * 6

    uplink.published.clear()
    central.telemetry_tick(now_ms=2000)
    assert uplink.published == []  # el batch ya se vació, nada nuevo que publicar


def test_telemetry_tick_batches_multiple_chargers_sorted_by_id():
    central, downlink, uplink, _, clock = make_central()
    _join(central, clock, charger_id_hint=3)
    _join(central, clock, charger_id_hint=2)
    for cid, current_ma, energy_delta in ((3, 8_000, 10), (2, 16_000, 22)):
        payload = struct.pack("<HH", current_ma, energy_delta)
        frame = build_frame(MessageType.TELEMETRY, src_id=cid, dst_id=0, seq=1, payload=payload)
        central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=1000)

    central.telemetry_tick(now_ms=1000)

    _, published_payload, _, _ = uplink.published[0]
    count = struct.unpack_from("<H", published_payload, 0)[0]
    first = struct.unpack_from("<HHH", published_payload, 2)
    second = struct.unpack_from("<HHH", published_payload, 8)
    assert count == 2
    assert first == (2, 16_000, 22)  # ordenado por charger_id
    assert second == (3, 8_000, 10)


def _join(central, clock, charger_id_hint):
    device_uid = bytes([charger_id_hint]) * 6
    payload = struct.pack("<6sH", device_uid, 1)
    frame = build_frame(MessageType.JOIN, src_id=0, dst_id=0, seq=charger_id_hint, payload=payload)
    central.handle_frame(mac=MAC_A, raw_bytes=frame, now_ms=clock.now_ms())
