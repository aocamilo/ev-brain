# ADR 0004: Identidad lógica de 16 bits en vez de MAC como identificador de protocolo

## Estado
Aceptado

## Contexto

El protocolo ESP-NOW necesita identificar de forma estable a cada cargador (`src_id`/`dst_id` en cada trama, ver [10-protocolo-espnow.md](../10-protocolo-espnow.md)). La opción obvia es usar la dirección MAC de cada ESP32 (6 bytes, ya única por fabricación).

## Opciones consideradas

1. **Usar la MAC física** de cada ESP32 como identificador en el protocolo.
2. **Identidad lógica de 16 bits** (`charger_id`), asignada por la central en el `JOIN`, con una tabla `charger_id ↔ MAC` mantenida internamente.

## Decisión

Identidad lógica de 16 bits.

## Justificación

- **Tramas más pequeñas**: 2 bytes en vez de 6 por cada campo de dirección, relevante bajo el límite de 250 B de ESP-NOW.
- **Desacopla identidad de hardware de transporte**: el resto del sistema (dominio, persistencia, servidor) referencia `charger_id`, no una MAC — más legible y estable si algún día cambia el mecanismo de transporte.
- **Habilita simulación realista sin hardware físico**: dado que la identidad no depende de la MAC, **una sola ESP32 física puede simular 60 `charger_id` distintos** enviando tramas con MAC propia pero `src_id` variable. Esto es lo que permite la prueba de carga de la fase 8 sin comprar 60 placas.
- Sigue habiendo una MAC física real por debajo (la necesita ESP-NOW para el envío unicast), pero vive solo en el adaptador (`adapters/espnow_downlink.py`) y en la tabla de la central — el dominio nunca la ve.

## Consecuencias

- La central debe persistir la tabla `charger_id → MAC` en NVS, y reconstruirla o esperar nuevos `JOIN` tras un reinicio si se pierde.
- El aprovisionamiento distingue dos identificadores con propósitos distintos: `device_uid` (identidad de fábrica, usado una vez para asociar hardware a usuario) y `charger_id` (identidad de protocolo, asignada por la central, usada en cada trama). Ver [02-glosario-y-dominio.md](../02-glosario-y-dominio.md).
