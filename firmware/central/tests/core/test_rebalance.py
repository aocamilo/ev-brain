from core.rebalance import RebalancePlan


def make_plan(
    reduced_limits,
    previous_limits,
    requester_id=99,
    requester_current_ma=16_000,
    budget_ma=50_000,
    started_at_ms=0,
):
    return RebalancePlan(
        reduced_limits=reduced_limits,
        previous_limits=previous_limits,
        requester_id=requester_id,
        requester_current_ma=requester_current_ma,
        budget_ma=budget_ma,
        started_at_ms=started_at_ms,
    )


def test_commits_when_all_ack_and_measured_current_settles_under_budget():
    plan = make_plan(
        reduced_limits={2: 10_000, 3: 10_000},
        previous_limits={2: 16_000, 3: 16_000},
        requester_current_ma=16_000,
        budget_ma=50_000,
    )

    plan.on_ack(charger_id=2, now_ms=100)
    plan.on_ack(charger_id=3, now_ms=150)
    plan.on_telemetry(charger_id=2, measured_current_ma=10_000)
    plan.on_telemetry(charger_id=3, measured_current_ma=9_500)

    outcome = plan.evaluate(now_ms=150 + RebalancePlan.SETTLE_MS)

    assert outcome == "COMMITTED"


def test_rolls_back_when_ack_never_arrives_after_max_retries():
    plan = make_plan(
        reduced_limits={2: 10_000},
        previous_limits={2: 16_000},
    )

    outcome = plan.evaluate(now_ms=RebalancePlan.ACK_TIMEOUT_MS * RebalancePlan.MAX_RETRIES + 1)

    assert outcome == "ROLLED_BACK"
    assert plan.failure_reason == "ack_timeout"


def test_rolls_back_when_measured_current_has_not_settled_under_the_new_limit():
    plan = make_plan(
        reduced_limits={2: 10_000},
        previous_limits={2: 16_000},
    )
    plan.on_ack(charger_id=2, now_ms=100)
    plan.on_telemetry(charger_id=2, measured_current_ma=14_000)  # no bajó a 10_000

    outcome = plan.evaluate(now_ms=100 + RebalancePlan.SETTLE_MS)

    assert outcome == "ROLLED_BACK"
    assert plan.failure_reason == "current_did_not_settle"


def test_rolls_back_when_no_telemetry_arrived_by_settle_deadline():
    plan = make_plan(
        reduced_limits={2: 10_000},
        previous_limits={2: 16_000},
    )
    plan.on_ack(charger_id=2, now_ms=100)
    # sin telemetría

    outcome = plan.evaluate(now_ms=100 + RebalancePlan.SETTLE_MS)

    assert outcome == "ROLLED_BACK"
    assert plan.failure_reason == "current_did_not_settle"


def test_commits_even_when_reduced_current_sums_close_to_the_budget():
    # El plan NO vuelve a sumar "todo lo medido" contra budget_ma al
    # comprometer: esa aritmética ya la garantizó el allocator (ver
    # core/allocator.py) al construir reduced_limits/requester_current_ma.
    # Aquí solo hace falta confirmar que el cargador reducido obedeció.
    plan = make_plan(
        reduced_limits={2: 10_000},
        previous_limits={2: 16_000},
        requester_current_ma=10_000,
        budget_ma=20_000,  # 10_000 + 10_000 == 20_000, exacto
    )
    plan.on_ack(charger_id=2, now_ms=100)
    plan.on_telemetry(charger_id=2, measured_current_ma=10_000)

    outcome = plan.evaluate(now_ms=100 + RebalancePlan.SETTLE_MS)

    assert outcome == "COMMITTED"


def test_telemetry_from_a_charger_unrelated_to_this_plan_does_not_affect_the_outcome():
    # Encontrado en hardware real (docs/80-plan-de-pruebas.md): sumar TODA
    # la telemetría recibida mientras el plan estuvo activo -- incluida la
    # de cargadores sin relación con esta negociación puntual -- inflaba el
    # total y rechazaba admisiones válidas. La telemetría de un cargador que
    # no está en reduced_limits no debe poder hacer fallar el commit.
    plan = make_plan(
        reduced_limits={2: 10_000},
        previous_limits={2: 16_000},
        requester_current_ma=10_000,
        budget_ma=20_000,
    )
    plan.on_ack(charger_id=2, now_ms=100)
    plan.on_telemetry(charger_id=2, measured_current_ma=10_000)
    plan.on_telemetry(charger_id=999, measured_current_ma=500_000)  # ajeno a este plan

    outcome = plan.evaluate(now_ms=100 + RebalancePlan.SETTLE_MS)

    assert outcome == "COMMITTED"


def test_rollback_leaves_previous_limits_untouched_and_accessible():
    previous = {2: 16_000, 3: 20_000}
    plan = make_plan(reduced_limits={2: 10_000, 3: 12_000}, previous_limits=previous)

    plan.evaluate(now_ms=RebalancePlan.ACK_TIMEOUT_MS * RebalancePlan.MAX_RETRIES + 1)

    assert plan.previous_limits == {2: 16_000, 3: 20_000}


def test_plan_with_no_reduction_needed_can_commit_immediately_at_settle_time():
    plan = make_plan(
        reduced_limits={},
        previous_limits={},
        requester_current_ma=10_000,
        budget_ma=50_000,
        started_at_ms=0,
    )

    outcome = plan.evaluate(now_ms=RebalancePlan.SETTLE_MS)

    assert outcome == "COMMITTED"


def test_plan_with_no_reduction_needed_commits_without_waiting_for_settle():
    # si nadie tiene que ceder corriente, no hay nada físico que esperar a
    # que se asiente: exigir SETTLE_MS de todas formas solo serializa
    # innecesariamente la admisión de cargadores nuevos cuando sobra
    # presupuesto (evidenciado por el simulador de flota con 60 nodos).
    plan = make_plan(
        reduced_limits={},
        previous_limits={},
        requester_current_ma=10_000,
        budget_ma=50_000,
        started_at_ms=1_000,
    )

    outcome = plan.evaluate(now_ms=1_000)  # el mismo instante en que se creó

    assert outcome == "COMMITTED"


def test_evaluate_before_settle_time_returns_none_while_still_waiting():
    plan = make_plan(reduced_limits={2: 10_000}, previous_limits={2: 16_000})
    plan.on_ack(charger_id=2, now_ms=100)
    plan.on_telemetry(charger_id=2, measured_current_ma=10_000)

    outcome = plan.evaluate(now_ms=100 + RebalancePlan.SETTLE_MS - 1)

    assert outcome is None


def test_chargers_needing_retry_returns_pending_ones_after_ack_timeout_elapses():
    plan = make_plan(reduced_limits={2: 10_000, 3: 10_000}, previous_limits={2: 16_000, 3: 16_000})
    plan.on_ack(charger_id=2, now_ms=100)  # 3 sigue pendiente

    due = plan.chargers_needing_retry(now_ms=RebalancePlan.ACK_TIMEOUT_MS + 1)

    assert due == [3]


def test_chargers_needing_retry_is_empty_before_the_timeout_window():
    plan = make_plan(reduced_limits={2: 10_000}, previous_limits={2: 16_000})

    due = plan.chargers_needing_retry(now_ms=10)

    assert due == []
