import pytest

from proto.auth import HMAC_SIZE, ReplayGuard, compute_hmac, verify_hmac


def test_compute_hmac_returns_8_bytes():
    mac = compute_hmac(key=b"site-key", data=b"hello")

    assert len(mac) == HMAC_SIZE


def test_verify_hmac_accepts_a_matching_signature():
    data = b"header+payload"
    mac = compute_hmac(key=b"site-key", data=data)

    assert verify_hmac(key=b"site-key", data=data, hmac_bytes=mac) is True


def test_verify_hmac_rejects_a_tampered_payload():
    data = b"header+payload"
    mac = compute_hmac(key=b"site-key", data=data)

    assert verify_hmac(key=b"site-key", data=b"header+PAYLOAD", hmac_bytes=mac) is False


def test_verify_hmac_rejects_wrong_key():
    data = b"header+payload"
    mac = compute_hmac(key=b"site-key", data=data)

    assert verify_hmac(key=b"wrong-key", data=data, hmac_bytes=mac) is False


def test_replay_guard_accepts_first_sequence_seen():
    guard = ReplayGuard()

    assert guard.check_and_record(src_id=2, seq=1) is True


def test_replay_guard_accepts_increasing_sequences():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=1)

    assert guard.check_and_record(src_id=2, seq=2) is True


def test_replay_guard_rejects_a_repeated_sequence():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=5)

    assert guard.check_and_record(src_id=2, seq=5) is False


def test_replay_guard_rejects_sequence_far_older_than_the_window():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=100)

    assert guard.check_and_record(src_id=2, seq=100 - ReplayGuard.WINDOW_SIZE) is False


def test_replay_guard_accepts_out_of_order_sequence_within_the_window():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=10)
    guard.check_and_record(src_id=2, seq=12)

    assert guard.check_and_record(src_id=2, seq=11) is True


def test_replay_guard_rejects_that_same_out_of_order_sequence_twice():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=10)
    guard.check_and_record(src_id=2, seq=12)
    guard.check_and_record(src_id=2, seq=11)

    assert guard.check_and_record(src_id=2, seq=11) is False


def test_replay_guard_tracks_each_src_id_independently():
    guard = ReplayGuard()
    guard.check_and_record(src_id=2, seq=50)

    assert guard.check_and_record(src_id=3, seq=1) is True
