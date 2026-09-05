"""Autenticación de tramas (HMAC) y anti-replay. Ver docs/10-protocolo-espnow.md
y docs/60-seguridad.md.

HMAC implementado a mano sobre hashlib.sha256 (RFC 2104) en vez de depender del
módulo `hmac`, que no está garantizado en todos los builds de MicroPython.
"""

import hashlib

HMAC_SIZE = 8
_BLOCK_SIZE = 64


def compute_hmac(key, data):
    return _hmac_sha256(key, data)[:HMAC_SIZE]


def verify_hmac(key, data, hmac_bytes):
    expected = compute_hmac(key, data)
    return _constant_time_equal(expected, hmac_bytes)


def _hmac_sha256(key, data):
    if len(key) > _BLOCK_SIZE:
        key = hashlib.sha256(key).digest()
    key = key + b"\x00" * (_BLOCK_SIZE - len(key))
    o_key_pad = bytes(b ^ 0x5C for b in key)
    i_key_pad = bytes(b ^ 0x36 for b in key)
    inner = hashlib.sha256(i_key_pad + data).digest()
    return hashlib.sha256(o_key_pad + inner).digest()


def _constant_time_equal(a, b):
    if len(a) != len(b):
        return False
    diff = 0
    for x, y in zip(a, b):
        diff |= x ^ y
    return diff == 0


class ReplayGuard:
    """Ventana deslizante de anti-replay por src_id (algoritmo clásico tipo IPsec)."""

    WINDOW_SIZE = 32

    def __init__(self):
        self._highest_seq = {}
        self._window_bitmap = {}

    def check_and_record(self, src_id, seq):
        highest = self._highest_seq.get(src_id, -1)
        bitmap = self._window_bitmap.get(src_id, 0)

        if seq > highest:
            shift = seq - highest
            bitmap = 0 if shift >= self.WINDOW_SIZE else (bitmap << shift)
            bitmap = (bitmap | 1) & ((1 << self.WINDOW_SIZE) - 1)
            self._highest_seq[src_id] = seq
            self._window_bitmap[src_id] = bitmap
            return True

        diff = highest - seq
        if diff >= self.WINDOW_SIZE:
            return False

        bit = 1 << diff
        if bitmap & bit:
            return False

        self._window_bitmap[src_id] = bitmap | bit
        return True
