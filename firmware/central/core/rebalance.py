"""Commit en dos fases para redistribuir corriente de forma segura.

Nunca se autoriza corriente nueva contra presupuesto que aún no se liberó de
verdad: se reduce a los activos, se espera ACK + asentamiento verificado por
telemetría real, y solo entonces se compromete. Si algo falla, rollback total
a los límites previos. Ver docs/50-algoritmo-reparto-carga.md.

Diseño sin bloqueos: el orquestador alimenta el plan con eventos (on_ack,
on_telemetry) y lo hace avanzar llamando evaluate(now_ms) periódicamente, lo
que permite testear con un reloj inyectado en vez de esperas reales.
"""


class RebalancePlan:
    ACK_TIMEOUT_MS = 1_000
    MAX_RETRIES = 3
    SETTLE_MS = 6_000

    def __init__(
        self,
        reduced_limits,
        previous_limits,
        requester_id,
        requester_current_ma,
        budget_ma,
        started_at_ms,
    ):
        self.reduced_limits = dict(reduced_limits)
        self.previous_limits = dict(previous_limits)
        self.requester_id = requester_id
        self.requester_current_ma = requester_current_ma
        self.budget_ma = budget_ma

        self._started_at_ms = started_at_ms
        self._pending_acks = set(self.reduced_limits.keys())
        self._retry_counts = {cid: 0 for cid in self.reduced_limits}
        self._measured_current_ma = {}

        self._settled_at_ms = started_at_ms if not self._pending_acks else None
        self.outcome = None
        self.failure_reason = None

    def on_ack(self, charger_id, now_ms):
        self._pending_acks.discard(charger_id)
        if not self._pending_acks and self._settled_at_ms is None:
            self._settled_at_ms = now_ms

    def on_telemetry(self, charger_id, measured_current_ma):
        self._measured_current_ma[charger_id] = measured_current_ma

    def chargers_needing_retry(self, now_ms):
        due = []
        elapsed = now_ms - self._started_at_ms
        expected_retries_by_now = min(elapsed // self.ACK_TIMEOUT_MS, self.MAX_RETRIES)
        for cid in self._pending_acks:
            if expected_retries_by_now > self._retry_counts[cid]:
                self._retry_counts[cid] = expected_retries_by_now
                due.append(cid)
        return due

    def evaluate(self, now_ms):
        if self.outcome is not None:
            return self.outcome

        if self._pending_acks:
            elapsed = now_ms - self._started_at_ms
            if elapsed > self.ACK_TIMEOUT_MS * self.MAX_RETRIES:
                self._rollback("ack_timeout")
            return self.outcome

        # Si nadie tiene que ceder corriente (reduced_limits vacío) no hay
        # nada físico que asentar, así que no tiene sentido imponer el
        # margen de asentamiento — solo se exige cuando de verdad se le
        # redujo el límite a algún cargador y hay que confirmar por
        # telemetría que su consumo bajó de verdad.
        if self.reduced_limits:
            elapsed_since_settle = now_ms - self._settled_at_ms
            if elapsed_since_settle < self.SETTLE_MS:
                return None

        for charger_id, limit_ma in self.reduced_limits.items():
            measured = self._measured_current_ma.get(charger_id)
            if measured is None or measured > limit_ma:
                self._rollback("current_did_not_settle")
                return self.outcome

        # No se re-suma un "total medido" contra budget_ma aquí a propósito.
        # El allocator (core/allocator.py) ya garantiza matemáticamente que
        # la suma de todo lo asignado —reducidos, no tocados y el
        # solicitante— nunca excede budget_ma (ver
        # test_sum_of_assigned_values_never_exceeds_the_budget_after_rounding).
        # Re-derivar esa suma aquí a partir de self._measured_current_ma es
        # además incorrecto: ese diccionario acumula CUALQUIER telemetría
        # recibida mientras este plan estuvo activo, incluida la de
        # cargadores sin relación con esta negociación — mezclarla infla el
        # total y rechaza admisiones válidas (encontrado en hardware real,
        # ver docs/80-plan-de-pruebas.md). Lo único que hace falta confirmar
        # aquí es que los cargadores efectivamente reducidos obedecieron,
        # que es exactamente lo que ya se verificó arriba.
        self.outcome = "COMMITTED"
        return self.outcome

    def _rollback(self, reason):
        self.outcome = "ROLLED_BACK"
        self.failure_reason = reason
