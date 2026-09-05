# Firmware — ESP32 Central

MicroPython, arquitectura de puertos y adaptadores. Ver [`docs/11-firmware-central.md`](../../docs/11-firmware-central.md) para el diseño completo.

## Estructura

```
core/        # Dominio puro: reparto, sesiones, cuota, presupuesto, rebalanceo — sin hardware
ports/       # Interfaces hacia hardware (downlink, uplink, storage, reloj)
adapters/    # Implementaciones reales: ESP-NOW, MQTT, filesystem, reloj — sí dependen de MicroPython
app/         # orchestrator.py: cablea todo lo anterior
tests/       # pytest — corre en el Mac, sin flashear nada
stubs/       # módulos machine/network/espnow/micropython mínimos, solo para poder importar adapters/ en CPython
main.py      # bootstrap real, corre en el ESP32
hardware_load_test.py   # prueba de carga en hardware real (no es un test de pytest)
```

`proto/` (tramas ESP-NOW, HMAC, anti-replay) vive en [`../common/proto/`](../common/proto/), compartido con `firmware/charger/` — es justo donde una divergencia entre central y cargador sería más cara de encontrar. `pyproject.toml` lo resuelve vía `pythonpath`, `make deploy` lo copia al dispositivo igual que antes.

## Desarrollo (sin hardware)

```bash
make test       # corre toda la suite de pytest
```

## Despliegue (con la ESP32 conectada)

```bash
make flash-micropython PORT=/dev/cu.usbserial-XXXX   # una sola vez, borra todo lo anterior
make deploy PORT=/dev/cu.usbserial-XXXX               # copia core/ports/proto/adapters/app/lib/main.py
make repl PORT=/dev/cu.usbserial-XXXX                 # REPL interactivo
```

Antes de correr `main.py` en el dispositivo hace falta un `/config.json` en la raíz del filesystem del ESP32 — ver `config.example.json` para el formato.

## Simulador de flota (sin hardware)

```bash
make simulate    # 60 cargadores virtuales contra la Central real, en el Mac
```

Ver [`../simulator/`](../simulator/) y [`../../docs/80-plan-de-pruebas.md`](../../docs/80-plan-de-pruebas.md).

## Prueba de carga en hardware real

```bash
mpremote connect <puerto> run hardware_load_test.py
```

Corre 60 cargadores sintéticos contra la `Central` real en el propio ESP32, midiendo `gc.mem_free()` real. Ver [`docs/adr/0005-frozen-bytecode-diferido.md`](../../docs/adr/0005-frozen-bytecode-diferido.md) para los resultados obtenidos.
