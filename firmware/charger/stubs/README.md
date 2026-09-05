# Stubs para correr en CPython

`core/` es dominio puro y **no importa estos módulos**. Estos stubs existen para que `adapters/` (que sí depende de `machine`/`network`/`espnow`, específicos de MicroPython) pueda **importarse** en el host — para tests que verifiquen el cableado de `app/charger.py` con fakes — sin fallar con `ModuleNotFoundError`.

No implementan comportamiento real de hardware: son lo mínimo para que el import no explote. Cualquier test que dependa de la lectura real del Control Pilot, el PWM real o el radio real debe correr en la ESP32 física (ver [`../../../docs/80-plan-de-pruebas.md`](../../../docs/80-plan-de-pruebas.md)).

`machine.py` y `network.py` extienden los stubs de `firmware/central/stubs/` con `ADC` y `PWM` (que la central no necesita, pero el cargador sí para leer el Control Pilot y generarlo).
