# Protocolo ESP-NOW (bus local)

## Por qué ESP-NOW y no WiFi normal

Ver [ADR 0001](./adr/0001-espnow-vs-softap.md). En resumen: los cargadores no tienen acceso al WiFi del conjunto (red aislada por diseño), y **SoftAP soporta un máximo de 10 clientes** — insuficiente para 21–60 cargadores. ESP-NOW no tiene ese límite de asociación (aunque sí un límite real de **20 peers en total**, del cual 1 se reserva de forma permanente para broadcast — quedan 19 unicast simultáneos, resueltos con un pool LRU — ver más abajo).

## Restricción de una sola radio

La ESP32 Central opera en modo **WiFi STA** conectada al router del conjunto (para el uplink MQTT). ESP-NOW comparte la misma radio, así que **queda forzado al canal WiFi que tenga el router en cada momento**. Si el router cambia de canal, hay que re-sincronizar la flota — ver "Descubrimiento de canal" abajo.

## Formato de trama

Trama binaria, máximo 250 B (límite físico de ESP-NOW), empaquetada con `struct`:

```
┌────────┬─────────┬──────────┬──────────┬──────────┬────────┬──────────────┬──────────┐
│ ver(1) │ type(1) │ flags(1) │ src_id(2)│ dst_id(2)│ seq(4) │ payload(N)   │ hmac(8)  │
└────────┴─────────┴──────────┴──────────┴──────────┴────────┴──────────────┴──────────┘
  19 bytes de overhead + payload (máximo 231 B)
```

| Campo | Tipo | Descripción |
|---|---|---|
| `ver` | `u8` | Versión del protocolo. Permite evolucionar sin romper flotas mixtas. |
| `type` | `u8` | Tipo de mensaje (tabla abajo). |
| `flags` | `u8` | Bit 0: requiere ACK de aplicación. Bits 1-7: reservados. |
| `src_id` | `u16` LE | Identidad lógica del emisor. `0x0000` reservado para la central. |
| `dst_id` | `u16` LE | Identidad lógica del destinatario. `0xFFFF` = broadcast (solo beacons). |
| `seq` | `u32` LE | Contador monotónico por emisor, persistido en NVS. Anti-replay. |
| `payload` | bytes | Específico de cada `type`, ver abajo. |
| `hmac` | `u8[8]` | HMAC-SHA256 truncado a 8 bytes sobre todo lo anterior, con la clave de sitio. |

`src_id`/`dst_id` son **identidades lógicas de 16 bits, no direcciones MAC**. La central mantiene la tabla `charger_id → MAC` aprendida durante el `JOIN`. Esto desacopla identidad de transporte — ver [ADR 0004](./adr/0004-identidad-logica-vs-mac.md) — y es lo que permite que un único ESP32 simule 60 cargadores virtuales para pruebas (fase 7 del firmware).

## Tipos de mensaje

| `type` | Nombre | Dirección | Payload | Uso |
|---|---|---|---|---|
| `0x01` | `BEACON` | Central → broadcast | `channel(1), site_id_hash(4)` | Descubrimiento de canal, cada 2 s. |
| `0x02` | `JOIN` | Cargador → Central | `device_uid(6), fw_version(2)` | Alta de un cargador nuevo o reconexión. |
| `0x03` | `JOIN_ACK` | Central → Cargador | `charger_id(2), site_id_hash(4)` | Confirma alta, asigna identidad lógica. |
| `0x04` | `HEARTBEAT` | Cargador → Central | `state(1), current_ma(2)` | Cada 2 s mientras está activo. |
| `0x05` | `PLUG_EVENT` | Cargador → Central | `cp_state(1)` | Cambio de estado del Control Pilot (vehículo conectado/desconectado). |
| `0x06` | `AUTH_REQUEST` | Cargador → Central | — | El residente pidió iniciar carga desde la PWA (la central ya lo sabe por el flujo REST→MQTT, este mensaje es la confirmación local del cargador). |
| `0x07` | `AUTH_GRANT` | Central → Cargador | `max_current_ma(2), quota_wh(4)` | Autoriza inicio de carga con límite y cuota. |
| `0x08` | `AUTH_DENY` | Central → Cargador | `reason(1)` | Deniega (sin saldo, límite alcanzado, etc). |
| `0x09` | `SET_LIMIT` | Central → Cargador | `max_current_ma(2)` | Ajuste de corriente durante rebalanceo (fase PREPARE). |
| `0x0A` | `SET_LIMIT_ACK` | Cargador → Central | `applied_current_ma(2)` | Confirma que aplicó el nuevo límite. |
| `0x0B` | `TELEMETRY` | Cargador → Central | `current_ma(2), energy_wh_delta(2)` | Consumo desde el último reporte, cada 5 s. |
| `0x0C` | `STOP` | Central → Cargador | `reason(1)` | Corte remoto (fraude, mantenimiento, fin de sesión). |
| `0x0D` | `STOP_ACK` | Cargador → Central | `total_energy_wh(4)` | Confirma corte y reporta energía total de la sesión. |
| `0x0E` | `SUBSTATION_REPORT` | Sub estación → Central | `total_current_ma(2), voltage_dv(2)` | Medición periódica del consumo total del conjunto. |
| `0x0F` | `ALARM` | Sub estación → Central | `code(1), value(2)` | Evento de alarma (temperatura, disparo de protección). |

## Descubrimiento y re-sincronización de canal

1. Al arrancar, un cargador **barre los canales 1–13** escuchando `BEACON`.
2. Al recibir uno válido (HMAC correcto, `site_id_hash` esperado), fija ese canal y envía `JOIN`.
3. Si el cargador **pierde 5 `BEACON` consecutivos** (10 s sin beacon, ya que se emiten cada 2 s), vuelve a barrear canales.

Así, si el router del conjunto cambia de canal automáticamente (frecuente en routers domésticos), toda la flota se re-sincroniza sola en como máximo ~10-15 s, sin intervención manual.

## Gestión de peers (límite de 20)

ESP-NOW (ESP-IDF) soporta máximo **20 peers en total**, no 20 unicast más el broadcast aparte. Con hasta 60 cargadores, la central mantiene un **pool LRU de 19 peers unicast**: antes de cada envío unicast, si el destino no está en el pool, se hace `espnow.add_peer()` y se expulsa el peer usado menos recientemente (`espnow.del_peer()`). El registro completo de 60 cargadores (MAC, estado, última actividad) vive en `core/registry.py`, independiente del pool de peers físico, que es un detalle del adaptador `adapters/espnow_downlink.py`.

El slot restante es para el peer de broadcast (`ff:ff:ff:ff:ff:ff`), registrado una sola vez al construir el adaptador y de forma permanente (no participa del LRU). **A diferencia de la API cruda de ESP-NOW, el módulo `espnow` de MicroPython exige que incluso la MAC de broadcast esté registrada como peer antes de poder enviarle** — sin ese registro, el primer `BEACON` revienta con `OSError(ESP_ERR_ESPNOW_NOT_FOUND)`. Encontrado en hardware real (ver [ADR 0001](./adr/0001-espnow-vs-softap.md)), no documentado así en ningún lado de antemano.

## Autenticación y anti-replay

El cifrado nativo de ESP-NOW (`espnow.set_pmk`) está limitado a 6-10 peers cifrados según la implementación, insuficiente para 60 nodos. En su lugar:

- Cada trama lleva **HMAC-SHA256 truncado a 8 bytes**, calculado con una **clave de sitio** derivada por dispositivo (ver [60-seguridad.md](./60-seguridad.md)).
- El campo `seq` es un contador monotónico por emisor. La central mantiene una **ventana deslizante** por `charger_id` (últimos 32 `seq` vistos) y rechaza tramas repetidas o fuera de ventana.

## Reintentos y ACKs de aplicación

ESP-NOW da un ACK de **capa MAC** (confirma que el radio del destino recibió la trama), pero no garantiza que la aplicación la procesó. Para mensajes que lo requieren (`flags` bit 0, notablemente `SET_LIMIT` y `AUTH_GRANT`), se espera el ACK de **aplicación** correspondiente con timeout de 1 s y hasta 3 reintentos antes de considerar el nodo no responsivo.

## Contrato esperado del firmware del cargador

Este documento define lo que la central espera recibir/enviar. El lado del cargador está implementado en `firmware/charger/` (migrado desde el sketch Arduino original) y cumple lo siguiente, verificado contra la Central real (ver [`docs/42-cargador-verificacion-manual.md`](./42-cargador-verificacion-manual.md)):

- Enviar `JOIN` al descubrir un `BEACON` válido; si no llega `JOIN_ACK`, el reintento no es por backoff explícito sino que coincide con el mismo temporizador de 10 s del failsafe (ver abajo), que también dispara un nuevo barrido de canales.
- Enviar `HEARTBEAT` cada 2 s mientras está `PLUGGED` o en sesión activa.
- Aplicar `SET_LIMIT` ajustando el duty cycle del CP en menos de 5 s (margen IEC 61851) y responder `SET_LIMIT_ACK` con la corriente realmente aplicada (puede diferir del pedido si el vehículo negoció distinto).
- Si no recibe ningún mensaje de la central en 10 s, degradar localmente a `I_MIN` (6 A) por seguridad; a los 30 s, cortar la carga (abrir contactor) de forma autónoma.

Detalle completo del contrato en [12-firmware-cargador.md](./12-firmware-cargador.md).
