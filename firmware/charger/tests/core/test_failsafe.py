from core.failsafe import DEGRADE_TIMEOUT_MS, CUT_TIMEOUT_MS, FailsafeTimer, Level


def test_starts_ok():
    f = FailsafeTimer()
    assert f.level(now_ms=0) == Level.OK


def test_stays_ok_before_degrade_timeout():
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    assert f.level(now_ms=DEGRADE_TIMEOUT_MS - 1) == Level.OK


def test_degrades_at_timeout():
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    assert f.level(now_ms=DEGRADE_TIMEOUT_MS) == Level.DEGRADE


def test_stays_degraded_before_cut_timeout():
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    assert f.level(now_ms=CUT_TIMEOUT_MS - 1) == Level.DEGRADE


def test_cuts_at_timeout():
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    assert f.level(now_ms=CUT_TIMEOUT_MS) == Level.CUT


def test_recording_a_message_resets_the_timer():
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    f.record_message(now_ms=5000)
    assert f.level(now_ms=5000 + DEGRADE_TIMEOUT_MS - 1) == Level.OK


def test_beacon_counts_as_a_message():
    # El único tráfico Central->Cargador garantizado y periódico es el
    # BEACON cada 2s (docs/10-protocolo-espnow.md) -- es lo único que
    # mantiene vivos estos temporizadores en la práctica.
    f = FailsafeTimer()
    f.record_message(now_ms=0)
    f.record_message(now_ms=2000)
    f.record_message(now_ms=4000)
    assert f.level(now_ms=4000 + DEGRADE_TIMEOUT_MS - 1) == Level.OK
