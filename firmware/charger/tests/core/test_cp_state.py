from core.cp_state import CpStateClassifier, State


def test_starts_in_state_a():
    c = CpStateClassifier()
    assert c.state == State.A


def test_state_a_stays_a_above_threshold():
    c = CpStateClassifier()
    c.update(10.5, now_ms=0)
    assert c.state == State.A


def test_state_a_to_b_is_immediate_no_debounce():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)
    assert c.state == State.B


def test_state_b_to_a_is_immediate_no_debounce():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)
    c.update(10.5, now_ms=100)
    assert c.state == State.A


def test_state_b_to_c_requires_debounce_below_threshold():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)  # -> B
    c.update(6.0, now_ms=100)  # por debajo de B->C, empieza a debounce
    assert c.state == State.B


def test_state_b_to_c_commits_after_stabilization_window():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)  # -> B
    c.update(6.0, now_ms=100)  # empieza debounce
    c.update(6.0, now_ms=1101)  # 1001 ms después, pasó la ventana de 1000 ms
    assert c.state == State.C


def test_state_b_to_c_resets_debounce_if_voltage_recovers():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)  # -> B
    c.update(6.0, now_ms=100)  # empieza debounce
    c.update(9.0, now_ms=200)  # sube de nuevo, cancela debounce
    c.update(6.0, now_ms=1101)  # nueva ventana, todavía no pasaron 1000 ms desde los 200
    assert c.state == State.B


def test_state_c_to_b_requires_debounce_above_threshold():
    c = _in_state_c()
    c.update(7.9, now_ms=2000)  # por encima de C->B, empieza debounce
    assert c.state == State.C


def test_state_c_to_b_commits_after_stabilization_window():
    c = _in_state_c()
    c.update(7.9, now_ms=2000)
    c.update(7.9, now_ms=3001)
    assert c.state == State.B


def test_state_c_to_error_is_immediate():
    c = _in_state_c()
    c.update(2.0, now_ms=2000)
    assert c.state == State.ERROR


def test_error_recovers_to_a_above_threshold():
    c = _in_state_c()
    c.update(2.0, now_ms=2000)  # -> ERROR
    c.update(3.6, now_ms=2100)
    assert c.state == State.A


def test_error_stays_error_below_recovery_threshold():
    c = _in_state_c()
    c.update(2.0, now_ms=2000)  # -> ERROR
    c.update(3.4, now_ms=2100)
    assert c.state == State.ERROR


def _in_state_c():
    c = CpStateClassifier()
    c.update(9.0, now_ms=0)
    c.update(6.0, now_ms=100)
    c.update(6.0, now_ms=1101)
    assert c.state == State.C
    return c
