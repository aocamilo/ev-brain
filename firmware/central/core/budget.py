"""Cálculo del presupuesto de corriente disponible para reparto entre EV.

Ver docs/50-algoritmo-reparto-carga.md y docs/13-firmware-subestacion.md.
"""

SUBSTATION_TIMEOUT_MS = 60_000


class BudgetCalculator:
    def __init__(
        self,
        configured_max_current_ma,
        site_capacity_ma,
        safety_factor,
        static_fallback_current_ma,
    ):
        self._configured_max_current_ma = configured_max_current_ma
        self._site_capacity_ma = site_capacity_ma
        self._safety_factor = safety_factor
        self._static_fallback_current_ma = static_fallback_current_ma
        self._last_report_ms = None
        self._non_ev_current_ma = 0

    def update_config(
        self,
        configured_max_current_ma=None,
        site_capacity_ma=None,
        safety_factor=None,
        static_fallback_current_ma=None,
    ):
        if configured_max_current_ma is not None:
            self._configured_max_current_ma = configured_max_current_ma
        if site_capacity_ma is not None:
            self._site_capacity_ma = site_capacity_ma
        if safety_factor is not None:
            self._safety_factor = safety_factor
        if static_fallback_current_ma is not None:
            self._static_fallback_current_ma = static_fallback_current_ma

    def report_substation(self, now_ms, non_ev_current_ma):
        self._last_report_ms = now_ms
        self._non_ev_current_ma = non_ev_current_ma

    def available_ma(self, now_ms):
        if self._substation_is_stale(now_ms):
            return self._static_fallback_current_ma
        physical_cap = self._site_capacity_ma * self._safety_factor - self._non_ev_current_ma
        return min(self._configured_max_current_ma, physical_cap)

    def _substation_is_stale(self, now_ms):
        if self._last_report_ms is None:
            return True
        return (now_ms - self._last_report_ms) > SUBSTATION_TIMEOUT_MS
