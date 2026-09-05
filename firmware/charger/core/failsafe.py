"""Failsafe local, autónomo, no negociable. Ver docs/12-firmware-cargador.md.

El cargador no puede depender exclusivamente de la central para dejar de
entregar corriente ante un fallo de comunicación -- es un requisito de
seguridad eléctrica, no un detalle de protocolo. El único tráfico
Central->Cargador periódico y garantizado es el BEACON cada 2s
(docs/10-protocolo-espnow.md), así que en la práctica es lo que mantiene
vivo este temporizador; cualquier otro mensaje recibido también cuenta.
"""

DEGRADE_TIMEOUT_MS = 10_000
CUT_TIMEOUT_MS = 30_000


class Level:
    OK = "OK"
    DEGRADE = "DEGRADE"
    CUT = "CUT"


class FailsafeTimer:
    def __init__(self):
        self._last_message_ms = None

    def record_message(self, now_ms):
        self._last_message_ms = now_ms

    def level(self, now_ms):
        if self._last_message_ms is None:
            return Level.OK
        elapsed = now_ms - self._last_message_ms
        if elapsed >= CUT_TIMEOUT_MS:
            return Level.CUT
        if elapsed >= DEGRADE_TIMEOUT_MS:
            return Level.DEGRADE
        return Level.OK
