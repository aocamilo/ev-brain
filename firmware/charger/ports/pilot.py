"""Puerto hacia el hardware del Control Pilot: lectura de voltaje, PWM de
salida y relés de potencia. Ver docs/12-firmware-cargador.md.
"""


class PilotPort:
    def read_voltage(self):
        """Voltaje de pico del CP reconstruido, en voltios (float)."""
        raise NotImplementedError

    def set_duty(self, duty):
        """Aplica un duty cycle (0-1023) al PWM del CP."""
        raise NotImplementedError

    def set_relays(self, closed):
        """Cierra (True) o abre (False) los relés de potencia."""
        raise NotImplementedError
