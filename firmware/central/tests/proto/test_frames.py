import pytest

from proto.frames import HEADER_SIZE, HMAC_SIZE, MAX_PAYLOAD_SIZE, Frame, FrameError, MessageType, pack, unpack


def test_round_trip_pack_and_unpack_preserves_all_fields():
    frame = Frame(
        type=MessageType.HEARTBEAT,
        flags=0,
        src_id=12,
        dst_id=0,
        seq=42,
        payload=b"\x01\x02\x03",
    )

    packed = pack(frame, hmac_bytes=b"\xaa" * HMAC_SIZE)
    unpacked, hmac_bytes = unpack(packed)

    assert unpacked.type == MessageType.HEARTBEAT
    assert unpacked.flags == 0
    assert unpacked.src_id == 12
    assert unpacked.dst_id == 0
    assert unpacked.seq == 42
    assert unpacked.payload == b"\x01\x02\x03"
    assert hmac_bytes == b"\xaa" * HMAC_SIZE


def test_round_trip_with_empty_payload():
    frame = Frame(type=MessageType.AUTH_REQUEST, flags=0, src_id=5, dst_id=0, seq=1, payload=b"")

    packed = pack(frame, hmac_bytes=b"\x00" * HMAC_SIZE)
    unpacked, _ = unpack(packed)

    assert unpacked.payload == b""


def test_packing_rejects_payload_exceeding_max_size():
    frame = Frame(
        type=MessageType.TELEMETRY,
        flags=0,
        src_id=1,
        dst_id=0,
        seq=1,
        payload=b"\x00" * (MAX_PAYLOAD_SIZE + 1),
    )

    with pytest.raises(FrameError):
        pack(frame, hmac_bytes=b"\x00" * HMAC_SIZE)


def test_packing_accepts_payload_at_exactly_max_size():
    frame = Frame(
        type=MessageType.TELEMETRY,
        flags=0,
        src_id=1,
        dst_id=0,
        seq=1,
        payload=b"\x00" * MAX_PAYLOAD_SIZE,
    )

    packed = pack(frame, hmac_bytes=b"\x00" * HMAC_SIZE)

    assert len(packed) == HEADER_SIZE + MAX_PAYLOAD_SIZE + HMAC_SIZE


def test_unpack_rejects_frame_shorter_than_header_plus_hmac():
    with pytest.raises(FrameError):
        unpack(b"\x00" * (HEADER_SIZE + HMAC_SIZE - 1))


def test_unpack_rejects_frame_exceeding_physical_max_size():
    from proto.frames import MAX_FRAME_SIZE

    with pytest.raises(FrameError):
        unpack(b"\x00" * (MAX_FRAME_SIZE + 1))


def test_unpack_rejects_unsupported_protocol_version():
    frame = Frame(type=MessageType.HEARTBEAT, flags=0, src_id=1, dst_id=0, seq=1, payload=b"")
    packed = bytearray(pack(frame, hmac_bytes=b"\x00" * HMAC_SIZE))
    packed[0] = 99  # corrompe el byte de versión

    with pytest.raises(FrameError):
        unpack(bytes(packed))
