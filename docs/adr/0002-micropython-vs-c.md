# ADR 0002: MicroPython sobre la ESP32-WROOM actual, no C/ESP-IDF

## Estado
Aceptado

## Contexto

El firmware de la central debe correr en la ESP32-WROOM ya disponible (sin PSRAM, ~100 KB de heap útil), manejando hasta 60 cargadores, ESP-NOW, y una conexión MQTT sobre TLS. El usuario tiene preferencia explícita por Python para el firmware de las ESP32.

## Opciones consideradas

1. **MicroPython en la WROOM actual** — sin cambiar hardware.
2. **MicroPython en una placa con PSRAM** (WROVER/S3) — más margen de memoria, mismo lenguaje.
3. **C/ESP-IDF** — máximo control y estabilidad, en cualquier ESP32.

## Decisión

MicroPython sobre la ESP32-WROOM actual, con la puerta abierta a migrar a una placa con PSRAM si una prueba de carga explícita (fase 8 del plan de implementación del firmware) demuestra que la memoria es insuficiente.

## Justificación

- Preferencia explícita del usuario por Python, y mayor velocidad de desarrollo/iteración que C.
- No cambiar hardware todavía evita gasto y tiempo de espera cuando aún no está probado que la WROOM sea insuficiente.
- El riesgo de memoria se mitiga con disciplina de diseño: dominio con arrays binarios preasignados (no dicts/JSON en el camino caliente), frozen bytecode, y una prueba de carga temprana y explícita antes de construir el resto del sistema sobre esta base.
- Si la prueba de carga falla, la salida es migrar a WROVER/S3 (mismo lenguaje, más memoria) — no reescribir en C, que sería un cambio mucho más costoso.

## Consecuencias

- El firmware debe seguir reglas estrictas de memoria desde el día 1 (ver [11-firmware-central.md](../11-firmware-central.md)): cero estructuras dinámicas en el camino caliente, `gc.collect()` explícito, frozen bytecode.
- La fase 8 del plan de implementación (prueba de carga con 60 nodos simulados, midiendo heap) es un checkpoint obligatorio, no opcional, antes de dar el firmware por terminado.
- Si se migra a WROVER/S3 en el futuro, el dominio puro (`core/`, `proto/`) no cambia — solo se recompila y, si acaso, se ajustan los adaptadores.
