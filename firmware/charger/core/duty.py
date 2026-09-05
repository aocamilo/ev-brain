"""Conversión entre corriente (mA) y duty cycle del PWM del Control Pilot.
Ver docs/12-firmware-cargador.md.

    corriente_max_A = duty_cycle_% x 0.6      (para duty entre 10% y 85%)

Por debajo de I_MIN_MA (10% duty, 6 A) el estándar no permite modular
corriente de forma fina: el cargador debe suspender, nunca ofrecer un duty
proporcionalmente menor. PWM_MAX_DUTY/PWM_SUSPEND_DUTY replican la
resolución de 10 bits del sketch Arduino original
(legacy/cargador-basico.ino): duty 1023 = +12V continuos = "sin corriente
ofrecida", el mismo valor que ese sketch usaba para el estado A.
"""

PWM_MAX_DUTY = 1023
PWM_SUSPEND_DUTY = 1023

_MIN_DUTY_PERCENT = 10
_MAX_DUTY_PERCENT = 85
_AMPS_PER_PERCENT = 0.6

I_MIN_MA = round(_MIN_DUTY_PERCENT * _AMPS_PER_PERCENT * 1000)  # 6000 mA


def ma_to_duty(current_ma):
    """mA -> valor de duty (0-1023). None si current_ma está por debajo del
    mínimo operable -- el llamador debe aplicar PWM_SUSPEND_DUTY en ese caso,
    nunca un duty proporcionalmente menor.
    """
    if current_ma < I_MIN_MA:
        return None
    percent = (current_ma / 1000) / _AMPS_PER_PERCENT
    percent = min(percent, _MAX_DUTY_PERCENT)
    return round(percent / 100 * PWM_MAX_DUTY)


def duty_to_ma(duty):
    """Duty (0-1023) -> mA que ese duty representa. 0 para None, 0 o
    PWM_SUSPEND_DUTY (ninguno de los dos ofrece corriente).
    """
    if duty is None or duty <= 0 or duty >= PWM_SUSPEND_DUTY:
        return 0
    percent = duty / PWM_MAX_DUTY * 100
    return round(percent * _AMPS_PER_PERCENT * 1000)
