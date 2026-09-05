import pytest

from core.registry import Registry, RegistryFullError


def test_registers_a_new_charger():
    registry = Registry()

    registry.add(charger_id=2)

    assert registry.contains(2) is True


def test_unknown_charger_is_not_contained():
    registry = Registry()

    assert registry.contains(999) is False


def test_registers_up_to_the_maximum_of_60_chargers():
    registry = Registry()

    for charger_id in range(2, 62):  # 60 cargadores: ids 2..61
        registry.add(charger_id)

    assert all(registry.contains(cid) for cid in range(2, 62))


def test_rejects_the_61st_charger():
    registry = Registry()
    for charger_id in range(2, 62):
        registry.add(charger_id)

    with pytest.raises(RegistryFullError):
        registry.add(charger_id=999)


def test_adding_the_same_charger_twice_is_idempotent():
    registry = Registry()
    registry.add(charger_id=2)

    registry.add(charger_id=2)  # no debe lanzar ni ocupar un segundo slot

    for charger_id in range(3, 62):
        registry.add(charger_id)  # llena el resto de los 60 slots sin error


def test_removes_a_registered_charger():
    registry = Registry()
    registry.add(charger_id=2)

    registry.remove(charger_id=2)

    assert registry.contains(2) is False


def test_removing_an_unknown_charger_does_not_raise():
    registry = Registry()

    registry.remove(charger_id=999)


def test_charger_id_zero_is_reserved_and_never_contained():
    registry = Registry()

    assert registry.contains(0) is False


def test_adding_charger_id_zero_raises():
    registry = Registry()

    with pytest.raises(ValueError):
        registry.add(charger_id=0)


def test_lookup_of_unknown_charger_returns_none():
    registry = Registry()

    assert registry.get(charger_id=999) is None


def test_lookup_returns_the_last_reported_heartbeat():
    registry = Registry()
    registry.add(charger_id=2)

    registry.update_heartbeat(charger_id=2, now_ms=1000, measured_current_ma=6000)

    record = registry.get(charger_id=2)
    assert record.charger_id == 2
    assert record.last_seen_ms == 1000
    assert record.measured_current_ma == 6000


def test_update_heartbeat_on_unknown_charger_raises():
    registry = Registry()

    with pytest.raises(KeyError):
        registry.update_heartbeat(charger_id=999, now_ms=1000, measured_current_ma=6000)


def test_active_ids_lists_all_registered_chargers_sorted():
    registry = Registry()
    registry.add(charger_id=5)
    registry.add(charger_id=2)
    registry.add(charger_id=9)

    assert registry.active_ids() == [2, 5, 9]


def test_active_ids_is_empty_for_a_fresh_registry():
    registry = Registry()

    assert registry.active_ids() == []
