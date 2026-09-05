"""Empaquetado binario de la trama ESP-NOW. Ver docs/10-protocolo-espnow.md.

ver(1) | type(1) | flags(1) | src_id(2) LE | dst_id(2) LE | seq(4) LE | payload(N) | hmac(8)
"""

import struct

FRAME_VERSION = 1

_HEADER_FORMAT = "<BBBHHI"  # ver, type, flags, src_id, dst_id, seq
HEADER_SIZE = struct.calcsize(_HEADER_FORMAT)  # 11 bytes
HMAC_SIZE = 8
MAX_FRAME_SIZE = 250  # límite físico de ESP-NOW
MAX_PAYLOAD_SIZE = MAX_FRAME_SIZE - HEADER_SIZE - HMAC_SIZE  # 231 bytes


class MessageType:
    BEACON = 0x01
    JOIN = 0x02
    JOIN_ACK = 0x03
    HEARTBEAT = 0x04
    PLUG_EVENT = 0x05
    AUTH_REQUEST = 0x06
    AUTH_GRANT = 0x07
    AUTH_DENY = 0x08
    SET_LIMIT = 0x09
    SET_LIMIT_ACK = 0x0A
    TELEMETRY = 0x0B
    STOP = 0x0C
    STOP_ACK = 0x0D
    SUBSTATION_REPORT = 0x0E
    ALARM = 0x0F


class FrameError(Exception):
    pass


class Frame:
    def __init__(self, type, flags, src_id, dst_id, seq, payload):
        self.type = type
        self.flags = flags
        self.src_id = src_id
        self.dst_id = dst_id
        self.seq = seq
        self.payload = payload


def pack_header_and_payload(frame):
    """Empaqueta todo lo que auth.py debe firmar (todo menos el hmac)."""
    if len(frame.payload) > MAX_PAYLOAD_SIZE:
        raise FrameError(
            f"payload de {len(frame.payload)} bytes excede el máximo de {MAX_PAYLOAD_SIZE}"
        )
    header = struct.pack(
        _HEADER_FORMAT,
        FRAME_VERSION,
        frame.type,
        frame.flags,
        frame.src_id,
        frame.dst_id,
        frame.seq,
    )
    return header + frame.payload


def pack(frame, hmac_bytes):
    if len(hmac_bytes) != HMAC_SIZE:
        raise FrameError(f"hmac debe tener {HMAC_SIZE} bytes, recibió {len(hmac_bytes)}")
    return pack_header_and_payload(frame) + hmac_bytes


def unpack(data):
    if len(data) < HEADER_SIZE + HMAC_SIZE:
        raise FrameError(f"trama demasiado corta: {len(data)} bytes")
    if len(data) > MAX_FRAME_SIZE:
        raise FrameError(f"trama excede el máximo físico de {MAX_FRAME_SIZE} bytes")

    header = data[:HEADER_SIZE]
    payload = data[HEADER_SIZE:-HMAC_SIZE]
    hmac_bytes = data[-HMAC_SIZE:]

    ver, type_, flags, src_id, dst_id, seq = struct.unpack(_HEADER_FORMAT, header)
    if ver != FRAME_VERSION:
        raise FrameError(f"versión de protocolo no soportada: {ver}")

    frame = Frame(type=type_, flags=flags, src_id=src_id, dst_id=dst_id, seq=seq, payload=payload)
    return frame, hmac_bytes
