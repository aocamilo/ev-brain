"""Máquina de estados operativa del cargador. Ver docs/12-firmware-cargador.md
y docs/10-protocolo-espnow.md.

BOOT -> IDLE -> PLUGGED -> AUTH_REQUESTED -> CHARGING
                   ^                            |
                   +---------- stop ------------+
         (unplug desde PLUGGED/AUTH_REQUESTED/CHARGING -> IDLE, inmediato)

A diferencia de la sesión del lado central (core/session.py de
firmware/central, un objeto por sesión que termina en FINISHED sin
retorno), esta FSM es del propio dispositivo y debe ciclar indefinidamente
durante toda su vida operativa: cada `stop`/`unplug` vuelve a un estado
reutilizable, no a uno terminal, porque el mismo cargador atenderá muchas
sesiones de carga a lo largo del tiempo.

`grant` es deliberadamente válido desde IDLE, PLUGGED y AUTH_REQUESTED: la
central puede autorizar sin que el cargador haya llegado a enviar
AUTH_REQUEST -- el flujo REST (POST /me/charger/start) publica auth/response
sin exigir un auth/request previo (ver
firmware/central/app/orchestrator.py:284-290, y
apps/api AuthorizeChargeUseCase). El cargador debe aceptar esa autorización
igual, no rechazarla por no coincidir con el camino "feliz" de AUTH_REQUEST.
"""


class State:
    BOOT = "BOOT"
    IDLE = "IDLE"
    PLUGGED = "PLUGGED"
    AUTH_REQUESTED = "AUTH_REQUESTED"
    CHARGING = "CHARGING"


class InvalidTransitionError(Exception):
    pass


_TRANSITIONS = {
    "join_ack": {State.BOOT: State.IDLE},
    "plug": {State.IDLE: State.PLUGGED},
    "request_auth": {State.PLUGGED: State.AUTH_REQUESTED},
    "grant": {
        State.IDLE: State.CHARGING,
        State.PLUGGED: State.CHARGING,
        State.AUTH_REQUESTED: State.CHARGING,
    },
    "deny": {State.AUTH_REQUESTED: State.PLUGGED},
    "stop": {State.CHARGING: State.PLUGGED},
    "unplug": {
        State.PLUGGED: State.IDLE,
        State.AUTH_REQUESTED: State.IDLE,
        State.CHARGING: State.IDLE,
    },
}


class ChargerSession:
    def __init__(self):
        self.state = State.BOOT
        self.granted_current_ma = 0
        self.granted_quota_wh = 0

    def join_ack(self):
        self._transition("join_ack")

    def plug(self):
        self._transition("plug")

    def request_auth(self):
        self._transition("request_auth")

    def grant(self, max_current_ma, quota_wh):
        self._transition("grant")
        self.granted_current_ma = max_current_ma
        self.granted_quota_wh = quota_wh

    def deny(self):
        self._transition("deny")
        self.granted_current_ma = 0
        self.granted_quota_wh = 0

    def stop(self):
        self._transition("stop")
        self.granted_current_ma = 0
        self.granted_quota_wh = 0

    def unplug(self):
        self._transition("unplug")
        self.granted_current_ma = 0
        self.granted_quota_wh = 0

    def _transition(self, event):
        allowed = _TRANSITIONS[event]
        if self.state not in allowed:
            raise InvalidTransitionError(
                f"no se puede aplicar '{event}' en estado {self.state}"
            )
        self.state = allowed[self.state]
