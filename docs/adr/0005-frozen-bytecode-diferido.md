# ADR 0005: Frozen bytecode diferido — no fue necesario para pasar la prueba de carga

## Estado
Aceptado

## Contexto

El plan de implementación preveía, como paso final de la fase de prueba de carga, compilar `core/`, `proto/` y `app/` como *frozen bytecode* dentro de un firmware MicroPython personalizado (vía `manifest.py`), para liberar el heap que de otro modo ocupa el bytecode interpretado — condición de salida documentada en [ADR 0002](./0002-micropython-vs-c.md): si el heap libre no se sostenía por encima de ~25 KB, la salida era migrar a una ESP32-WROVER/S3 con PSRAM.

## Evidencia recogida en hardware real

Con la ESP32-D0WD-V3 conectada (4 MB flash, sin PSRAM — confirmado por `esptool flash_id`), se corrió `firmware/central/hardware_load_test.py` directamente en el dispositivo (no en un simulador): 60 cargadores registrados, sesiones activas, cuotas y ciclos de rebalanceo reales, con `gc.mem_free()` real del chip, durante **2 horas de tiempo simulado completas** (tiempo controlado explícitamente, no en tiempo real — ver el propio script):

| Momento | Heap libre |
|---|---|
| Arranque, antes de cargar el firmware | 165 KB |
| Tras importar todos los módulos (`core`, `ports`, `proto`, `adapters`, `app`) | 146 KB |
| Tras registrar 60 cargadores (JOIN real) | ~109 KB |
| Los 60 cargadores admitidos y cargando (t=200s simulados) | ~101 KB |
| En operación estable, el resto de las 2 horas simuladas (t=300s a t=7100s) | ~101 KB, **plano**, oscilando ±100 B |
| Mínimo observado en toda la corrida | 100.1 KB |

El heap se mantiene **más de 4 veces por encima del umbral de 25 KB** definido como condición de salida, y permanece **plano durante 2 horas simuladas completas** con los 60 cargadores activos y en cola vacía — sin tendencia de caída, es decir, sin fuga de memoria detectable.

Esta misma prueba, antes de las correcciones descritas en `docs/80-plan-de-pruebas.md`, encontró y sirvió para corregir dos bugs específicos de hardware (repetición de `array` no soportada en MicroPython, y `EspNowDownlink` sin activar la interfaz WLAN) y un bug de diseño en el commit en dos fases (`core/rebalance.py` sumaba telemetría no relacionada con el plan activo al verificar presupuesto) que en la primera corrida completa dejaba la admisión atascada en 31/60 cargadores para siempre. Corregido, la corrida limpia admite los 60 cargadores en menos de 4 minutos simulados y sostiene la operación sin degradación.

## Decisión

No se compila frozen bytecode ni se migra a WROVER/S3 en esta fase. La WROOM actual, con MicroPython interpretado normal (sin congelar), sostiene la carga completa de 60 cargadores con margen amplio.

## Justificación

- Compilar frozen bytecode requiere montar el toolchain completo de build de MicroPython (clonar el repositorio, instalar ESP-IDF, `mpy-cross`, compilar un firmware personalizado) — una inversión de tiempo y complejidad de entorno considerable.
- Esa inversión solo se justifica si el heap medido en hardware real *no* sostiene el umbral. Aquí lo sostiene con margen de sobra, así que la optimización no tiene beneficio medible que capturar todavía.
- Diferir esta decisión no cierra la puerta: si el sistema crece más allá de 60 cargadores, o se agregan funcionalidades que consuman heap adicional (por ejemplo, buffers TLS más grandes, más lógica en `core/`), el camino sigue disponible exactamente como estaba diseñado — `core/` y `proto/` no dependen de MicroPython, así que congelarlos más adelante no exige reescribir nada, solo compilar.

## Consecuencias

- El firmware de producción de esta primera versión corre como archivos `.py` normales copiados al filesystem interno (vía `make deploy`), no como bytecode congelado.
- Si en el futuro se decide congelar el bytecode, el trabajo se limita a: escribir `manifest.py` listando los módulos de `core/`, `proto/` y `app/`, y compilar un firmware MicroPython personalizado con ese manifiesto — sin tocar la lógica existente.
- La prueba de carga (`firmware/central/hardware_load_test.py`) queda como script reutilizable en el repositorio para repetir esta medición cuando la escala o las funcionalidades cambien.
