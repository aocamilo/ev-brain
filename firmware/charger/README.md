# Firmware — ESP32 Cargador

MicroPython, misma arquitectura de puertos y adaptadores que `firmware/central/`. Ver [`docs/12-firmware-cargador.md`](../../docs/12-firmware-cargador.md) para el diseño completo.

## Estructura

```
core/        # Dominio puro: estado del CP, duty cycle, failsafe, sesión operativa — sin hardware
ports/       # Interfaces hacia hardware (radio, pilot, storage, reloj)
adapters/    # Implementaciones reales: ESP-NOW, ADC/PWM/relés, filesystem, reloj — sí dependen de MicroPython
app/         # charger.py: cablea todo lo anterior
tests/       # pytest — corre en el Mac, sin flashear nada
stubs/       # módulos machine/network/espnow/micropython mínimos, solo para poder importar adapters/ en CPython
main.py      # bootstrap real, corre en el ESP32
legacy/      # sketch Arduino original (preservado) + volcado de la flash previa a la migración
```

`proto/` (framing, HMAC, anti-replay) vive en [`../common/proto/`](../common/proto/), compartido con `firmware/central/`.

## Desarrollo (sin hardware)

```bash
make test       # corre toda la suite de pytest
```

## Despliegue (con la ESP32 conectada)

```bash
make flash-micropython PORT=/dev/cu.usbserial-XXXX   # una sola vez, borra todo lo anterior
make deploy PORT=/dev/cu.usbserial-XXXX               # copia core/ports/proto/adapters/app/main.py
```

Antes de correr `main.py` en el dispositivo hace falta copiar un `/config.json` a mano (`fs cp config.json :config.json`) — ver `config.example.json` para el formato. Debe tener el **mismo** `site_key_hex` y `site_id_hash` que el `config.json` de la Central con la que va a hablar.

## Nota sobre `mpremote` y el bucle asyncio en curso

Cualquier comando `mpremote exec`/`fs cat`/etc. entra al REPL crudo, lo que **interrumpe el `asyncio.run(main())` que esté corriendo**. Después de inspeccionar el filesystem o ejecutar algo puntual, hace falta `mpremote reset` para que el firmware vuelva a arrancar limpio. No es un bug del firmware — es cómo funciona la entrada al REPL crudo en MicroPython, y aplica igual a `firmware/central/`.

## Legacy: el sketch Arduino original

`legacy/cargador-basico.ino` es el firmware que corría en esta misma placa antes de la migración: un EVSE J1772 autónomo, calibrado en hardware real, pero sin ninguna comunicación (autorizaba carga por su cuenta). Se preserva como referencia de la calibración electrónica — ver `legacy/README.md`.
