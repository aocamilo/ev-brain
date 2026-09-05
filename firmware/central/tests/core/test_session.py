import pytest

from core.session import ChargingSession, InvalidTransitionError, State


def test_new_session_starts_idle():
    session = ChargingSession(charger_id=2)

    assert session.state == State.IDLE


def test_plug_event_moves_idle_to_plugged():
    session = ChargingSession(charger_id=2)

    session.plug_event()

    assert session.state == State.PLUGGED


def test_request_auth_moves_plugged_to_pending_auth():
    session = ChargingSession(charger_id=2)
    session.plug_event()

    session.request_auth()

    assert session.state == State.PENDING_AUTH


def test_authorize_moves_pending_auth_to_authorized():
    session = ChargingSession(charger_id=2)
    session.plug_event()
    session.request_auth()

    session.authorize()

    assert session.state == State.AUTHORIZED


def test_deny_moves_pending_auth_back_to_idle():
    session = ChargingSession(charger_id=2)
    session.plug_event()
    session.request_auth()

    session.deny()

    assert session.state == State.IDLE


def test_start_charging_moves_authorized_to_charging():
    session = ChargingSession(charger_id=2)
    session.plug_event()
    session.request_auth()
    session.authorize()

    session.start_charging()

    assert session.state == State.CHARGING


def test_suspend_moves_charging_to_suspended():
    session = _charging_session()

    session.suspend()

    assert session.state == State.SUSPENDED


def test_resume_moves_suspended_back_to_charging():
    session = _charging_session()
    session.suspend()

    session.resume()

    assert session.state == State.CHARGING


def test_finish_moves_charging_to_finished():
    session = _charging_session()

    session.finish(reason="user_stopped")

    assert session.state == State.FINISHED
    assert session.end_reason == "user_stopped"


def test_finish_moves_suspended_to_finished_by_failsafe():
    session = _charging_session()
    session.suspend()

    session.finish(reason="heartbeat_lost")

    assert session.state == State.FINISHED
    assert session.end_reason == "heartbeat_lost"


def test_plug_event_from_charging_is_rejected():
    session = _charging_session()

    with pytest.raises(InvalidTransitionError):
        session.plug_event()


def test_authorize_from_idle_is_rejected():
    session = ChargingSession(charger_id=2)

    with pytest.raises(InvalidTransitionError):
        session.authorize()


def test_finish_from_idle_is_rejected():
    session = ChargingSession(charger_id=2)

    with pytest.raises(InvalidTransitionError):
        session.finish(reason="anything")


def _charging_session():
    session = ChargingSession(charger_id=2)
    session.plug_event()
    session.request_auth()
    session.authorize()
    session.start_charging()
    return session
