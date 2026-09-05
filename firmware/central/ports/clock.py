"""Puerto de reloj. Ver docs/11-firmware-central.md."""


class ClockPort:
    def now_ms(self):
        raise NotImplementedError

    def sleep_ms(self, ms):
        raise NotImplementedError
