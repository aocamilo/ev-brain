from core.budget import BudgetCalculator


def make_calculator(
    configured_max_current_ma=120_000,
    site_capacity_ma=140_000,
    safety_factor=0.9,
    static_fallback_current_ma=60_000,
):
    return BudgetCalculator(
        configured_max_current_ma=configured_max_current_ma,
        site_capacity_ma=site_capacity_ma,
        safety_factor=safety_factor,
        static_fallback_current_ma=static_fallback_current_ma,
    )


def test_budget_is_capacity_times_safety_factor_minus_non_ev_consumption():
    calc = make_calculator(
        configured_max_current_ma=200_000,  # tope administrativo no es el limitante aquí
        site_capacity_ma=100_000,
        safety_factor=0.9,
    )
    calc.report_substation(now_ms=0, non_ev_current_ma=20_000)

    # 100_000 * 0.9 - 20_000 = 70_000
    assert calc.available_ma(now_ms=0) == 70_000


def test_administrative_limit_wins_when_lower_than_physical_capacity():
    calc = make_calculator(
        configured_max_current_ma=50_000,  # más bajo que la capacidad física
        site_capacity_ma=140_000,
        safety_factor=0.9,
    )
    calc.report_substation(now_ms=0, non_ev_current_ma=10_000)

    assert calc.available_ma(now_ms=0) == 50_000


def test_falls_back_to_static_limit_when_substation_has_never_reported():
    calc = make_calculator(static_fallback_current_ma=60_000)

    assert calc.available_ma(now_ms=0) == 60_000


def test_falls_back_to_static_limit_after_60s_of_substation_silence():
    calc = make_calculator(static_fallback_current_ma=60_000)
    calc.report_substation(now_ms=0, non_ev_current_ma=10_000)

    assert calc.available_ma(now_ms=60_001) == 60_000


def test_still_uses_last_report_at_exactly_60s():
    calc = make_calculator(
        configured_max_current_ma=200_000,
        site_capacity_ma=100_000,
        safety_factor=0.9,
        static_fallback_current_ma=1_000,  # muy distinto, para distinguir claramente
    )
    calc.report_substation(now_ms=0, non_ev_current_ma=20_000)

    # 100_000 * 0.9 - 20_000 = 70_000, no debe haber caído aún al fallback
    assert calc.available_ma(now_ms=60_000) == 70_000


def test_recovers_normal_calculation_after_a_fresh_report():
    calc = make_calculator(
        configured_max_current_ma=200_000,
        site_capacity_ma=100_000,
        safety_factor=0.9,
        static_fallback_current_ma=1_000,
    )
    calc.report_substation(now_ms=0, non_ev_current_ma=20_000)
    calc.report_substation(now_ms=70_000, non_ev_current_ma=10_000)  # llega tarde pero llega

    # 100_000 * 0.9 - 10_000 = 80_000, ya no está en fallback
    assert calc.available_ma(now_ms=70_000) == 80_000


def test_update_config_changes_the_administrative_limit():
    calc = make_calculator(configured_max_current_ma=50_000, site_capacity_ma=200_000, safety_factor=1.0)
    calc.report_substation(now_ms=0, non_ev_current_ma=0)

    calc.update_config(configured_max_current_ma=30_000)

    assert calc.available_ma(now_ms=0) == 30_000


def test_update_config_leaves_unspecified_fields_unchanged():
    calc = make_calculator(
        configured_max_current_ma=50_000,
        site_capacity_ma=200_000,
        safety_factor=1.0,
        static_fallback_current_ma=1_000,
    )

    calc.update_config(configured_max_current_ma=30_000)

    assert calc.available_ma(now_ms=0) == 1_000  # fallback sin cambios, sub estación nunca reportó
