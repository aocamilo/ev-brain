"""Reparto del presupuesto de corriente entre las sesiones activas.

Equal-share con mínimo garantizado, redistribución del sobrante que dejan los
cargadores que topan su corriente máxima, y cola FIFO cuando la demanda excede
lo que el presupuesto puede sostener. Ver docs/50-algoritmo-reparto-carga.md.
"""

I_MIN_MA = 6_000
REDISTRIBUTION_PASSES = 3


class ChargerDemand:
    def __init__(self, charger_id, max_current_ma):
        self.charger_id = charger_id
        self.max_current_ma = max_current_ma


class AllocationResult:
    def __init__(self, assigned, queued):
        self.assigned = assigned  # dict charger_id -> corriente asignada (mA)
        self.queued = queued  # lista de charger_id en orden FIFO, sin cupo este ciclo


def allocate(budget_ma, demands):
    if not demands:
        return AllocationResult(assigned={}, queued=[])

    n_max = int(budget_ma // I_MIN_MA)
    active = demands[:n_max]
    queued = [d.charger_id for d in demands[n_max:]]

    caps = {d.charger_id: d.max_current_ma for d in active}
    assigned = _distribute(budget_ma, caps)
    return AllocationResult(assigned=assigned, queued=queued)


def _distribute(budget_ma, caps):
    remaining_ids = list(caps.keys())
    assigned = {}
    remaining_budget = budget_ma

    for _ in range(REDISTRIBUTION_PASSES):
        if not remaining_ids:
            break
        share = remaining_budget / len(remaining_ids)
        capped_this_round = [cid for cid in remaining_ids if caps[cid] <= share]
        if not capped_this_round:
            for cid in remaining_ids:
                assigned[cid] = share
            remaining_ids = []
            break
        for cid in capped_this_round:
            assigned[cid] = caps[cid]
            remaining_budget -= caps[cid]
        remaining_ids = [cid for cid in remaining_ids if cid not in assigned]

    if remaining_ids:
        share = remaining_budget / len(remaining_ids)
        for cid in remaining_ids:
            assigned[cid] = share

    for cid in assigned:
        # Truncar, nunca redondear hacia arriba: en un sistema de seguridad
        # eléctrica, sobre-asignar corriente por el redondeo no es
        # aceptable. Sub-asignar unos pocos mA por truncamiento sí lo es.
        assigned[cid] = max(int(assigned[cid]), I_MIN_MA)

    return assigned
