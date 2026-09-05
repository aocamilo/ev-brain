"""Regresión: corre el simulador de flota (firmware/simulator/host_simulator.py)
contra la Central real y confirma que, con presupuesto suficiente, ningún
cargador queda atascado esperando para siempre.

Este test existe porque el simulador encontró tres bugs reales que ningún
test unitario había cubierto: enrutamiento por charger_id antes de existir,
pérdida de _pending_grants en rollback, y sobre-asignación por redondeo hacia
arriba en el allocator bajo alta concurrencia. Ver docs/80-plan-de-pruebas.md.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "simulator"))

from host_simulator import run_scenario  # noqa: E402


def test_fleet_with_ample_budget_eventually_admits_everyone():
    result = run_scenario(num_chargers=20, budget_ma=500_000, duration_ms=200_000, tick_ms=200)

    assert result["stuck"] == 0
    assert result["charging"] == 20
    assert result["registered"] == 20


def test_fleet_with_scarce_budget_admits_exactly_what_fits_at_i_min():
    # budget=60_000 alcanza para exactamente 10 cargadores a I_MIN (6_000 c/u);
    # el resto debe quedar correctamente en cola (no es un bug, es la cola FIFO).
    result = run_scenario(num_chargers=20, budget_ma=60_000, duration_ms=200_000, tick_ms=200)

    assert result["charging"] == 10
    assert result["stuck"] == 10
