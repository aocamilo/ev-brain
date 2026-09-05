from core.duty import I_MIN_MA, PWM_MAX_DUTY, PWM_SUSPEND_DUTY, duty_to_ma, ma_to_duty


def test_ma_to_duty_at_i_min_returns_ten_percent_duty():
    # 6000 mA = 6 A -> 6 / 0.6 = 10 % duty, el mínimo operable exacto.
    assert ma_to_duty(I_MIN_MA) == round(0.10 * PWM_MAX_DUTY)


def test_ma_to_duty_below_i_min_returns_none():
    # Por debajo del mínimo operable, nunca se traduce a un duty
    # proporcionalmente menor -- el llamador debe suspender.
    assert ma_to_duty(I_MIN_MA - 1) == None  # noqa: E711


def test_ma_to_duty_zero_returns_none():
    assert ma_to_duty(0) is None


def test_ma_to_duty_matches_legacy_sketch_30a_value():
    # 30 A a 0.6 A/% = 50 % duty = 512/1023, el valor exacto que usaba
    # `dutyCycle30A` en el sketch Arduino original (legacy/cargador-basico.ino).
    assert ma_to_duty(30_000) == 512


def test_ma_to_duty_clamps_above_max_percent():
    # Por encima de 85 % el estándar reserva otro significado -- nunca se
    # debe pedir un duty mayor aunque la corriente otorgada sea muy alta.
    assert ma_to_duty(100_000) == round(0.85 * PWM_MAX_DUTY)


def test_duty_to_ma_of_suspend_duty_is_zero():
    assert duty_to_ma(PWM_SUSPEND_DUTY) == 0


def test_duty_to_ma_of_none_is_zero():
    assert duty_to_ma(None) == 0


def test_duty_to_ma_of_zero_is_zero():
    assert duty_to_ma(0) == 0


def test_duty_to_ma_roundtrips_approximately():
    duty = ma_to_duty(16_000)
    applied_ma = duty_to_ma(duty)
    assert abs(applied_ma - 16_000) < 100
