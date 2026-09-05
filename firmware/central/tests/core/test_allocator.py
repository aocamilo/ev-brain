from core.allocator import ChargerDemand, I_MIN_MA, allocate


def test_splits_budget_equally_when_nobody_hits_their_cap():
    demands = [
        ChargerDemand(charger_id=2, max_current_ma=20_000),
        ChargerDemand(charger_id=3, max_current_ma=20_000),
        ChargerDemand(charger_id=4, max_current_ma=20_000),
    ]

    result = allocate(budget_ma=30_000, demands=demands)

    assert result.assigned == {2: 10_000, 3: 10_000, 4: 10_000}
    assert result.queued == []


def test_redistributes_surplus_from_capped_charger_to_the_rest():
    demands = [
        ChargerDemand(charger_id=2, max_current_ma=8_000),  # topa por debajo del share
        ChargerDemand(charger_id=3, max_current_ma=20_000),
        ChargerDemand(charger_id=4, max_current_ma=20_000),
    ]

    result = allocate(budget_ma=30_000, demands=demands)

    # A topa en 8000; el sobrante (2000) se reparte entre B y C: 11000 c/u
    assert result.assigned == {2: 8_000, 3: 11_000, 4: 11_000}
    assert sum(result.assigned.values()) == 30_000


def test_clamps_to_i_min_when_share_would_fall_below_it_due_to_rounding():
    demands = [
        ChargerDemand(charger_id=2, max_current_ma=32_000),
        ChargerDemand(charger_id=3, max_current_ma=32_000),
    ]

    result = allocate(budget_ma=12_000, demands=demands)  # share exacto = I_MIN

    assert result.assigned == {2: I_MIN_MA, 3: I_MIN_MA}


def test_queues_requests_beyond_what_the_budget_can_sustain_at_i_min():
    demands = [
        ChargerDemand(charger_id=2, max_current_ma=32_000),
        ChargerDemand(charger_id=3, max_current_ma=32_000),
        ChargerDemand(charger_id=4, max_current_ma=32_000),
    ]

    # budget solo alcanza para 2 sesiones a I_MIN (12_000 / 6_000 = 2)
    result = allocate(budget_ma=12_000, demands=demands)

    assert set(result.assigned.keys()) == {2, 3}
    assert result.queued == [4]


def test_fifo_order_is_preserved_in_the_queue():
    demands = [
        ChargerDemand(charger_id=10, max_current_ma=32_000),
        ChargerDemand(charger_id=20, max_current_ma=32_000),
        ChargerDemand(charger_id=30, max_current_ma=32_000),
        ChargerDemand(charger_id=40, max_current_ma=32_000),
    ]

    result = allocate(budget_ma=6_000, demands=demands)  # solo alcanza para 1

    assert set(result.assigned.keys()) == {10}
    assert result.queued == [20, 30, 40]


def test_all_assigned_values_are_integers_even_when_the_split_does_not_divide_evenly():
    demands = [
        ChargerDemand(charger_id=2, max_current_ma=32_000),
        ChargerDemand(charger_id=3, max_current_ma=32_000),
        ChargerDemand(charger_id=4, max_current_ma=32_000),
    ]

    result = allocate(budget_ma=20_000, demands=demands)  # 20_000 / 3 no es entero

    assert all(isinstance(v, int) for v in result.assigned.values())


def test_sum_of_assigned_values_never_exceeds_the_budget_after_rounding():
    # Encontrado por el simulador de flota: redondear hacia arriba (round())
    # puede empujar la suma total unos pocos mA por encima del presupuesto
    # cuando hay muchos cargadores compartiendo un reparto que no divide
    # exacto. La central rechaza correctamente ese exceso (medida de
    # seguridad) pero el reintento recalcula lo mismo y nunca converge: un
    # atasco permanente. La corrección correcta es nunca redondear la
    # corriente asignada hacia arriba.
    demands = [ChargerDemand(charger_id=i, max_current_ma=32_000) for i in range(2, 35)]  # 33 cargadores

    result = allocate(budget_ma=500_000, demands=demands)  # 500_000 / 33 no es entero

    assert sum(result.assigned.values()) <= 500_000


def test_empty_demand_list_yields_no_assignment_and_no_queue():
    result = allocate(budget_ma=50_000, demands=[])

    assert result.assigned == {}
    assert result.queued == []
