# Firmware de la ESP32 Central

## Objetivo de diseño

El firmware debe correr de forma estable en una **ESP32-WROOM sin PSRAM** (~100 KB de heap útil) con hasta 60 cargadores activos, manteniendo TLS hacia el broker MQTT. Para lograrlo sin sacrificar velocidad de desarrollo, se separa estrictamente el **dominio** (lógica de reparto, protocolo, máquinas de estado) de la **infraestructura** (radio, red, almacenamiento), siguiendo puertos y adaptadores.

La razón práctica: el dominio y el protocolo se testean con `pytest` en el Mac, en milisegundos, sin flashear nada. Solo los adaptadores requieren hardware real.

## Estructura de carpetas

```
firmware/central/
  main.py                  # bootstrap: inicializa hardware, arranca orchestrator
  manifest.py              # lista de módulos para frozen bytecode (fase 8)
  core/                     # dominio PURO — no importa machine/network/espnow
    registry.py             # tabla de hasta 60 cargadores, en arrays binarios
    budget.py                # presupuesto disponible a partir de límite + sub estación
    allocator.py             # reparto equal-share + redistribución de sobrante + cola FIFO
    session.py               # máquina de estados de una sesión de carga
    quota.py                  # cuota de energía por sesión
    rebalance.py              # orquestación del commit en dos fases
  ports/                    # interfaces (clases abstractas / protocolos)
    downlink.py               # DownlinkPort: send(charger_id, frame), recv()
    uplink.py                  # UplinkPort: publish(topic, payload), subscribe(topic)
    storage.py                  # StoragePort: get/set persistente
    clock.py                     # ClockPort: now(), sleep_ms()
  adapters/                 # implementaciones concretas, SÍ dependen de MicroPython
    espnow_downlink.py
    mqtt_uplink.py
    nvs_storage.py
    rtc_clock.py
  proto/                    # protocolo de aplicación, también dominio puro
    frames.py                 # pack/unpack de tramas ESP-NOW
    auth.py                    # HMAC, anti-replay
  app/
    orchestrator.py           # tareas asyncio, cablea puertos con adaptadores
  tests/                    # pytest — corren en CPython, sin hardware
```

## Por qué `core/` y `proto/` no dependen de MicroPython

Ambos paquetes solo usan tipos y construcciones disponibles tanto en MicroPython como en CPython estándar (`struct`, `hashlib`, clases simples, sin `asyncio` de bajo nivel ni `machine`). Esto permite:

- Correr `pytest firmware/central/tests/` directamente en el Mac.
- Simular escenarios completos (60 cargadores, fallos de red, timeouts) sin flashear una sola vez.
- Aislar bugs de lógica de bugs de hardware/radio.

Los `ports/` son la frontera: definen la interfaz que `core/` necesita del mundo exterior (enviar una trama, saber la hora, persistir un valor) sin saber cómo se implementa. `adapters/` es donde vive todo lo que sí depende de `machine`, `network` o `espnow`.

## Tareas concurrentes (`app/orchestrator.py`)

El firmware usa `asyncio` (soportado en MicroPython) con estas tareas cooperativas:

| Tarea | Frecuencia | Responsabilidad |
|---|---|---|
| `beacon_task` | 2 s | Emite `BEACON` en broadcast con el canal actual. |
| `rx_task` | continua (event loop) | Recibe tramas ESP-NOW, valida HMAC/seq, despacha por `type` al dominio. |
| `rebalance_task` | on-demand (disparada por eventos: nueva solicitud, cargador desconectado, cambio de presupuesto) | Ejecuta el commit en dos fases (`core/rebalance.py`). |
| `telemetry_task` | 5 s | Agrega telemetría acumulada de todos los cargadores y la sube por MQTT en un solo mensaje empaquetado. |
| `uplink_task` | continua | Mantiene la conexión MQTT, procesa mensajes entrantes del servidor (config, autorizaciones, STOP). |
| `watchdog_task` | 5 s | Alimenta el watchdog hardware; verifica heartbeats de cargadores para failsafe. |

## Presupuesto de memoria

| Concepto | Estimado |
|---|---|
| Estado de 60 cargadores (`registry.py`, `bytearray` de 32 B/slot) | ~2 KB |
| Buffers de tramas ESP-NOW preasignados (RX/TX) | ~2 KB |
| Handshake TLS con el broker MQTT (pico transitorio) | 30–45 KB |
| Bytecode de la aplicación | **0 KB si está congelado** (ver fase 8) |
| Margen para heap fragmentado / picos de `asyncio` | resto |

Reglas duras aplicadas en todo `core/` y `adapters/`:

1. **Cero `json.dumps`/`json.loads` sobre estructuras grandes** en el camino caliente (ESP-NOW, rebalanceo). JSON solo se usa para mensajes MQTT poco frecuentes (config, comandos de control).
2. **Cero listas o diccionarios dinámicos** en el bucle de reparto — `registry.py` usa `bytearray` con slots fijos, indexados por `charger_id % 60` con resolución de colisiones simple (o un arreglo directo de 60 slots dado que `charger_id` se asigna secuencialmente por la central).
3. `micropython.alloc_emergency_exception_buf(100)` al inicio, para poder ver excepciones ocurridas en interrupciones.
4. `gc.collect()` explícito al final de cada ciclo de `rebalance_task` y `telemetry_task`.
4. El handshake TLS ocurre **al arranque**, antes de que el resto del sistema reserve sus buffers, para minimizar fragmentación.

Ver fase 8 del plan de implementación para la prueba de carga que valida (o refuta) que estos límites son suficientes en la WROOM actual.

## Failsafe y arranque

- **Watchdog de hardware** (`machine.WDT`): si el loop principal se cuelga, el chip se reinicia solo.
- **Estado persistente en NVS**: `registry` (tabla de cargadores conocidos) y contadores `seq` por peer sobreviven a un reinicio, para no perder anti-replay ni tener que re-descubrir toda la flota desde cero.
- **Arranque sin uplink**: si al encender no hay WiFi o el broker MQTT no responde, la central sigue operando el bus ESP-NOW con la última configuración conocida (persistida), pero **no autoriza sesiones nuevas** hasta recuperar el uplink (la autorización requiere validar saldo contra el servidor).

## Relación con el resto de los documentos

- Algoritmo de reparto y commit en dos fases: [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md).
- Formato de las tramas que empaqueta/desempaqueta `proto/frames.py`: [10-protocolo-espnow.md](./10-protocolo-espnow.md).
- Payloads y tópicos que produce/consume `adapters/mqtt_uplink.py`: [20-protocolo-mqtt.md](./20-protocolo-mqtt.md).
- Plan de pruebas end-to-end, incluida la prueba de carga de 60 nodos: [80-plan-de-pruebas.md](./80-plan-de-pruebas.md).
