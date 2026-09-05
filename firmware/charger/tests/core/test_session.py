import pytest

from core.session import ChargerSession, InvalidTransitionError, State


def test_starts_in_boot():
    s = ChargerSession()
    assert s.state == State.BOOT


def test_join_ack_moves_boot_to_idle():
    s = ChargerSession()
    s.join_ack()
    assert s.state == State.IDLE


def test_plug_moves_idle_to_plugged():
    s = _idle_session()
    s.plug()
    assert s.state == State.PLUGGED


def test_request_auth_moves_plugged_to_auth_requested():
    s = _idle_session()
    s.plug()
    s.request_auth()
    assert s.state == State.AUTH_REQUESTED


def test_grant_moves_auth_requested_to_charging():
    s = _idle_session()
    s.plug()
    s.request_auth()
    s.grant(max_current_ma=16_000, quota_wh=5_000)
    assert s.state == State.CHARGING
    assert s.granted_current_ma == 16_000
    assert s.granted_quota_wh == 5_000


def test_grant_moves_plugged_directly_to_charging():
    # La central puede autorizar sin que el cargador haya llegado a mandar
    # AUTH_REQUEST -- el flujo REST (POST /me/charger/start) dispara
    # auth/response sin exigir un auth/request previo del cargador (ver
    # firmware/central/app/orchestrator.py:284-290 y el comentario en
    # apps/api AuthorizeChargeUseCase). El cargador debe aceptarlo igual.
    s = _idle_session()
    s.plug()
    s.grant(max_current_ma=16_000, quota_wh=5_000)
    assert s.state == State.CHARGING


def test_grant_moves_idle_directly_to_charging():
    s = _idle_session()
    s.grant(max_current_ma=16_000, quota_wh=5_000)
    assert s.state == State.CHARGING


def test_deny_moves_auth_requested_back_to_plugged():
    s = _idle_session()
    s.plug()
    s.request_auth()
    s.deny()
    assert s.state == State.PLUGGED


def test_stop_moves_charging_back_to_plugged():
    s = _charging_session()
    s.stop()
    assert s.state == State.PLUGGED


def test_unplug_from_plugged_moves_to_idle():
    s = _idle_session()
    s.plug()
    s.unplug()
    assert s.state == State.IDLE


def test_unplug_from_auth_requested_moves_to_idle():
    s = _idle_session()
    s.plug()
    s.request_auth()
    s.unplug()
    assert s.state == State.IDLE


def test_unplug_from_charging_moves_to_idle():
    s = _charging_session()
    s.unplug()
    assert s.state == State.IDLE


def test_request_auth_from_idle_is_rejected():
    s = _idle_session()
    with pytest.raises(InvalidTransitionError):
        s.request_auth()


def test_plug_from_boot_is_rejected():
    s = ChargerSession()
    with pytest.raises(InvalidTransitionError):
        s.plug()


def test_stop_from_plugged_is_rejected():
    s = _idle_session()
    s.plug()
    with pytest.raises(InvalidTransitionError):
        s.stop()


def _idle_session():
    s = ChargerSession()
    s.join_ack()
    return s


def _charging_session():
    s = _idle_session()
    s.plug()
    s.request_auth()
    s.grant(max_current_ma=16_000, quota_wh=5_000)
    return s
