"""Cuota de energía por sesión: permite operar sin depender del uplink segundo a
segundo. Ver docs/50-algoritmo-reparto-carga.md.
"""


class QuotaExhaustedError(Exception):
    pass


class EnergyQuota:
    def __init__(self, granted_wh):
        self.remaining_wh = granted_wh

    def consume(self, energy_wh_delta):
        if self.is_exhausted():
            raise QuotaExhaustedError("la cuota ya está agotada")
        self.remaining_wh = max(0, self.remaining_wh - energy_wh_delta)

    def is_exhausted(self):
        return self.remaining_wh <= 0

    def renew(self, new_granted_wh):
        self.remaining_wh = new_granted_wh
