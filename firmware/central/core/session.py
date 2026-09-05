"""Máquina de estados de una sesión de carga. Ver docs/02-glosario-y-dominio.md.

IDLE -> PLUGGED -> PENDING_AUTH -> AUTHORIZED -> CHARGING <-> SUSPENDED -> FINISHED
                        |
                        +-> IDLE (AUTH_DENY)
"""


class State:
    IDLE = "IDLE"
    PLUGGED = "PLUGGED"
    PENDING_AUTH = "PENDING_AUTH"
    AUTHORIZED = "AUTHORIZED"
    CHARGING = "CHARGING"
    SUSPENDED = "SUSPENDED"
    FINISHED = "FINISHED"


class InvalidTransitionError(Exception):
    pass


# Mapa explícito de transiciones válidas: (evento) -> {estado_origen: estado_destino}
_TRANSITIONS = {
    "plug_event": {State.IDLE: State.PLUGGED},
    "request_auth": {State.PLUGGED: State.PENDING_AUTH},
    "authorize": {State.PENDING_AUTH: State.AUTHORIZED},
    "deny": {State.PENDING_AUTH: State.IDLE},
    "start_charging": {State.AUTHORIZED: State.CHARGING},
    "suspend": {State.CHARGING: State.SUSPENDED},
    "resume": {State.SUSPENDED: State.CHARGING},
    "finish": {State.CHARGING: State.FINISHED, State.SUSPENDED: State.FINISHED},
}


class ChargingSession:
    def __init__(self, charger_id):
        self.charger_id = charger_id
        self.state = State.IDLE
        self.end_reason = None

    def plug_event(self):
        self._transition("plug_event")

    def request_auth(self):
        self._transition("request_auth")

    def authorize(self):
        self._transition("authorize")

    def deny(self):
        self._transition("deny")

    def start_charging(self):
        self._transition("start_charging")

    def suspend(self):
        self._transition("suspend")

    def resume(self):
        self._transition("resume")

    def finish(self, reason):
        self._transition("finish")
        self.end_reason = reason

    def _transition(self, event):
        allowed = _TRANSITIONS[event]
        if self.state not in allowed:
            raise InvalidTransitionError(
                f"no se puede aplicar '{event}' en estado {self.state}"
            )
        self.state = allowed[self.state]
