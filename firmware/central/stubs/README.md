# Stubs para correr en CPython

`core/` y `proto/` son dominio puro y **no importan estos módulos**. Estos stubs existen para que `adapters/` (que sí depende de `machine`/`network`/`espnow`, específicos de MicroPython) pueda **importarse** en el host — por ejemplo en tests futuros que verifiquen el cableado del `orchestrator` con mocks — sin fallar con `ModuleNotFoundError`.

No implementan comportamiento real de hardware: son lo mínimo para que el import no explote. Cualquier test que dependa de comportamiento real de radio/red debe correr en la ESP32 física (ver [`../../../docs/80-plan-de-pruebas.md`](../../../docs/80-plan-de-pruebas.md)).
