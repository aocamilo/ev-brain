"""Clasificador de estado del Control Pilot con histéresis temporal. Ver
docs/12-firmware-cargador.md y docs/02-glosario-y-dominio.md.

Umbrales y ventana de estabilización portados tal cual del sketch Arduino
original (legacy/cargador-basico.ino), calibrados en hardware real para el
divisor resistivo 10k/3.3k de esa placa (estado A = 10.5V).

A<->B es inmediato (el vehículo se conecta/desconecta físicamente, no hay
ambigüedad que debounciar). B<->C requiere 1s de estabilización porque la
transición ocurre por decisión del vehículo (cierra su propia resistencia)
y un ruido momentáneo en la lectura no debe disparar el cierre de relés.
C->ERROR es inmediato (corto a tierra es una condición de seguridad).
"""

UMBRAL_A_A_B = 9.8
UMBRAL_B_A_A = 10.0
UMBRAL_B_A_C = 7.5
UMBRAL_C_A_B = 7.8
UMBRAL_ERROR = 3.0
UMBRAL_ERROR_RECOVERY = 3.5

TIEMPO_ESTABILIZACION_MS = 1000


class State:
    A = "A"
    B = "B"
    C = "C"
    ERROR = "ERROR"


class CpStateClassifier:
    def __init__(self):
        self.state = State.A
        self._debounce_started_ms = None

    def update(self, voltage, now_ms):
        handler = getattr(self, f"_update_{self.state.lower()}")
        handler(voltage, now_ms)
        return self.state

    def _update_a(self, voltage, now_ms):
        self._debounce_started_ms = None
        if voltage < UMBRAL_A_A_B:
            self.state = State.B

    def _update_b(self, voltage, now_ms):
        if voltage > UMBRAL_B_A_A:
            self.state = State.A
            self._debounce_started_ms = None
        elif voltage < UMBRAL_B_A_C:
            if self._settle(now_ms):
                self.state = State.C
                self._debounce_started_ms = None
        else:
            self._debounce_started_ms = None

    def _update_c(self, voltage, now_ms):
        if voltage < UMBRAL_ERROR:
            self.state = State.ERROR
            self._debounce_started_ms = None
        elif voltage > UMBRAL_C_A_B:
            if self._settle(now_ms):
                self.state = State.B
                self._debounce_started_ms = None
        else:
            self._debounce_started_ms = None

    def _update_error(self, voltage, now_ms):
        if voltage > UMBRAL_ERROR_RECOVERY:
            self.state = State.A
            self._debounce_started_ms = None

    def _settle(self, now_ms):
        """True cuando la condición de transición lleva sostenida al menos
        TIEMPO_ESTABILIZACION_MS. Arranca el temporizador en la primera
        lectura que cruza el umbral.
        """
        if self._debounce_started_ms is None:
            self._debounce_started_ms = now_ms
            return False
        return now_ms - self._debounce_started_ms >= TIEMPO_ESTABILIZACION_MS
