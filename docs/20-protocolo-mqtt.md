# Protocolo MQTT (Central ↔ Servidor)

## Por qué MQTT

Ver [ADR 0003](./adr/0003-mqtt-vs-websocket.md). Resumen: reconexión automática nativa, QoS para no perder mensajes de control críticos, **Last Will and Testament** para que el servidor detecte centrales caídas sin polling, y mensajes retenidos para que una central que reinicia obtenga la última configuración sin esperar a que el servidor se la reenvíe activamente.

## Broker

EMQX o Mosquitto, con TLS obligatorio (puerto 8883). Cada central se autentica con credenciales propias (usuario/password o certificado cliente — a definir en [60-seguridad.md](./60-seguridad.md)) generadas durante el aprovisionamiento del conjunto.

## Convención de tópicos

```
sites/{site_id}/central/status              (retained, LWT)
sites/{site_id}/central/config               (retained)
sites/{site_id}/central/telemetry/batch
sites/{site_id}/central/sessions/events
sites/{site_id}/central/substation
sites/{site_id}/central/alarms
sites/{site_id}/central/inventory            (retained)
sites/{site_id}/central/telemetry/detail
sites/{site_id}/central/grid
sites/{site_id}/central/ota/status

sites/{site_id}/server/auth/request
sites/{site_id}/server/auth/response
sites/{site_id}/server/commands/stop
sites/{site_id}/server/config/update
sites/{site_id}/server/ota/command
```

`{site_id}` es el UUID del conjunto. Los permisos del broker (ACL) restringen a cada central a publicar/suscribirse únicamente bajo su propio `site_id`.

## Mensajes

### `sites/{site_id}/central/status` (central → servidor, retained, QoS 1)

Publicado al conectar (`online`) y como **Last Will** (`offline`) si la conexión se cae de forma anómala.

```json
{ "state": "online", "fw_version": "1.0.0", "uptime_s": 12345 }
```

El backend persiste `fw_version` en `Site.centralFwVersion` cuando viene (el LWT `offline` no lo trae y no lo pisa).

### `sites/{site_id}/central/config` (servidor → central, retained, QoS 1)

Configuración de carga máxima (punto 1 de los requisitos). Al ser `retained`, una central que reinicia la recibe inmediatamente al suscribirse, sin esperar acción del servidor.

```json
{ "max_site_current_ma": 120000, "safety_factor": 0.9, "static_fallback_current_ma": 60000, "tariff_per_kwh": 900, "site_capacity_ma": 140000 }
```

`site_capacity_ma` es la capacidad física **por línea** de la acometida (breaker/transformador). Solo la usa el maestro Arduino con medidor de acometida (ver `central/grid`); la central MicroPython la ignora.

### `sites/{site_id}/server/auth/request` (central → servidor, QoS 1)

Solicitud de carga de un cargador (punto 2). La central la genera al recibir `AUTH_REQUEST` por ESP-NOW, ya asociada al `charger_id`.

```json
{ "charger_id": 12, "requested_at": "2026-08-04T10:15:00Z" }
```

### `sites/{site_id}/server/auth/response` (servidor → central, QoS 1)

Respuesta de autorización (punto 3). El servidor ya validó saldo del usuario asociado a ese `charger_id`.

```json
{ "charger_id": 12, "authorized": true, "max_current_ma": 16000, "quota_wh": 5000 }
```

Si `authorized: false`, incluye `reason` (`"insufficient_balance"`, `"charger_disabled"`, etc). La central traduce esto a `AUTH_GRANT`/`AUTH_DENY` por ESP-NOW.

### `sites/{site_id}/central/telemetry/batch` (central → servidor, QoS 0, cada 5 s)

Consumos agregados (punto 5). QoS 0 porque es información de alta frecuencia y no crítica individualmente — un lote perdido se compensa con el siguiente.

**Binario, no JSON** — a diferencia del resto de los tópicos de este documento. Construir hasta 60 objetos y serializarlos con `json.dumps` en cada ciclo de 5 s fragmenta el heap de la ESP32-WROOM lo suficiente como para provocar `MemoryError` bajo carga sostenida; se comprobó en hardware real durante la prueba de carga de la fase 8 (ver `docs/80-plan-de-pruebas.md`). El payload es un único `bytearray` preasignado:

```
count(u16) │ N × [ charger_id(u16) current_ma(u16) energy_wh_delta(u16) ]
```

Ordenado por `charger_id`. Para 60 lecturas son 362 bytes en una sola asignación, contra varios KB de objetos Python intermedios con JSON. El backend debe parsear este formato binario para este tópico específicamente — es la única excepción a JSON en todo el protocolo MQTT documentado aquí.

### `sites/{site_id}/central/sessions/events` (central → servidor, QoS 1)

Eventos discretos de sesión: inicio, fin, suspensión, motivo de fin. Usado para el histórico y para liquidar el saldo consumido.

```json
{ "charger_id": 12, "event": "finished", "total_energy_wh": 5230, "reason": "user_stopped" }
```

`event` puede ser también `"plugged"`, `"unplugged"` o `"started"`. **Solo `"finished"` liquida la sesión** (`SettleChargingSessionUseCase`); `plugged`/`unplugged` solo se registran en log.

La central v2 (`firmware/pintuev-arduino`) agrega `"session_id"` (u32 que asigna ella) a `started` y `finished`. El backend lo usa para no liquidar la sesión equivocada:
- `started` con `session_id` liga ese id a la sesión abierta del cargador (`ChargingSession.centralSessionId`), si todavía no tenía uno.
- `finished` se descarta si ese `session_id` ya se liquidó (duplicado tras reconexión) o si la sesión abierta está ligada a otro `session_id` (evento atrasado).
- Sin `session_id`, o con `0`, se mantiene el comportamiento anterior: clave `(site, charger_id)`.

### `sites/{site_id}/server/commands/stop` (servidor → central, QoS 1)

Parada remota de un cargador específico (punto 6).

```json
{ "charger_id": 12, "reason": "admin_stop" }
```

### `sites/{site_id}/central/substation` y `sites/{site_id}/central/alarms` (central → servidor)

Reenvío de lo recibido de la sub estación (punto 7), sin transformar.

### `sites/{site_id}/central/inventory` (central → servidor, retained, QoS 1)

Foto completa de la central y del bus ESP-NOW. Retained: la API la recibe al (re)conectarse sin esperar al próximo envío.

```json
{
  "central_fw_version": "2.0.0",
  "chargers": [
    { "charger_id": 1, "online": true, "fw_version": "2.0.0", "state": "standby", "mode": "slave", "ip": "192.168.1.20" }
  ]
}
```

`state` ∈ `standby | connected | charging | fault`, `mode` ∈ `slave | autonomous`. El backend actualiza `fwVersion/online/lastState/mode/lastSeenAt` **solo de cargadores ya registrados** (nunca da de alta desde MQTT); un cargador registrado que no aparece en la lista queda `online: false`. `lastSeenAt` solo avanza cuando el cargador viene `online: true`. `ip` se acepta pero no se persiste.

### `sites/{site_id}/central/telemetry/detail` (central → servidor, QoS 0)

Lectura detallada de un cargador (un mensaje por cargador), para diagnóstico en vivo en el panel de admin.

```json
{
  "charger_id": 2, "state": "charging", "pilot_v": 6.1, "grid_v": 228.4, "current_a": 15.9, "power_w": 3620, "pf": 0.99,
  "applied_current_a": 16, "energy_total_wh": 120000, "session_id": 17, "session_energy_wh": 1500, "session_seconds": 900,
  "flags": { "relay": true }, "mode": "slave", "fw_version": "2.0.0"
}
```

**No se persiste**: la API guarda en memoria solo la última lectura por (sitio, cargador) (`ChargerTelemetryDetailService`) y la expone en `GET /admin/sites/:siteId/devices`. La historia de consumo sigue siendo `telemetry/batch`.

### `sites/{site_id}/central/grid` (central → servidor, QoS 0, cada 5 s)

Solo lo publica un maestro con medidor de acometida (PZEM-004T en L1/L2[/L3], `grid 2|3`). Lectura por línea y presupuesto EV que el maestro está aplicando (gestión dinámica de carga, [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md)).

```json
{
  "mode": "monofasico_2l", "lines": 2, "fresh": true, "total_w": 5200, "total_va": 5600,
  "l": [ { "n": 1, "ok": true, "v": 121.5, "i": 24.1, "w": 2700, "pf": 0.93, "hz": 60.0 },
         { "n": 2, "ok": true, "v": 120.9, "i": 22.0, "w": 2500, "pf": 0.94, "hz": 60.0 } ],
  "ev_ma": 16000, "budget_ma": 20000, "budget_source": "medidor_acometida", "limited": true, "capacity_ma": 50000
}
```

- `fresh=false`: alguna línea sin lectura reciente (10 s). El maestro baja el presupuesto a `static_fallback_current_ma`: nunca supone que la red está libre.
- `budget_source`: `medidor_acometida` | `servidor` (sin medidor) | `servidor_sin_capacidad` (falta `site_capacity_ma`) | `fallback_medidor_caido` | `fallback_sin_config`.

**No se persiste**: la API guarda la última lectura por sitio en memoria (`GridTelemetryService`) y la expone como `grid` en `GET /admin/sites/:siteId/devices` (tarjeta "Red eléctrica" en Admin → Firmware).

### `sites/{site_id}/server/ota/command` (servidor → central, QoS 1, NO retained)

Orden de actualización de firmware (ver flujo en [70-operacion-y-despliegue.md](./70-operacion-y-despliegue.md#actualización-remota-de-firmware-ota)).

```json
{
  "ota_id": 42, "target": "charger", "charger_id": 2, "version": "2.0.1",
  "url": "http://192.168.1.10:3000/firmware/releases/<id>/binary?exp=<unix>&sig=<hex>",
  "sha256": "<64 hex>", "size": 123456
}
```

- `target`: `"central"` o `"charger"`. `charger_id` solo para `charger`; `0` (o ausente) = **todos los cargadores del sitio**.
- `url`: link firmado (HMAC-SHA256) con vencimiento ~1 h; no requiere sesión. Responde `application/octet-stream` con `Content-Length` exacto.
- `sha256` y `size` los calcula el servidor al subir el binario: el dispositivo debe verificarlos antes de marcar la partición como booteable.
- No retained: un comando retenido se re-ejecutaría en cada reconexión de la central.

### `sites/{site_id}/central/ota/status` (central → servidor, QoS 1)

Progreso/resultado de una OTA, por dispositivo.

```json
{ "ota_id": 42, "target": "charger", "charger_id": 2, "state": "downloading", "progress_pct": 40, "error_code": 0, "version": "2.0.0" }
```

- `state` ∈ `downloading | success | failed | rejected_busy`. `charger_id` es `null` para la central.
- `version` es la versión que el dispositivo reporta en ese momento (tras `success`, la nueva).
- El backend lo resuelve por `(ota_id, charger_id)`: para un despliegue a todos los cargadores hay una fila por cargador compartiendo el mismo `ota_id`. Un reporte con `charger_id` nulo/0 aplica a todas las filas de ese `ota_id` (p. ej. `rejected_busy` del lote completo). `ota_id` desconocido o de otro sitio se ignora.
- Idempotente frente a reentregas QoS 1; un `downloading` que llega tarde nunca pisa un estado terminal.

## QoS y garantías por tipo de mensaje

| Mensaje | QoS | Retained | Justificación |
|---|---|---|---|
| `status` | 1 | Sí + LWT | El servidor necesita saber con certeza si una central está viva. |
| `config` | 1 | Sí | Una central que reinicia debe recuperar la config sin esperar reenvío activo. |
| `auth/request`, `auth/response` | 1 | No | No se puede perder una autorización — implica dinero y seguridad. |
| `commands/stop` | 1 | No | Un corte remoto debe llegar garantizado. |
| `sessions/events` | 1 | No | Determina facturación e histórico. |
| `telemetry/batch` | 0 | No | Alta frecuencia, la pérdida ocasional es aceptable y se autocorrige con el siguiente lote. |
| `substation`, `alarms` | 1 | No | Las alarmas no se pueden perder. |
| `inventory` | 1 | Sí | La API debe conocer versiones/estado de los dispositivos apenas se conecta. |
| `telemetry/detail` | 0 | No | Diagnóstico en vivo; solo importa la última lectura. |
| `grid` | 0 | No | Diagnóstico en vivo de la acometida; el control (DLM) es local en el maestro. |
| `ota/command` | 1 | No | Debe llegar, pero nunca re-ejecutarse al reconectar. |
| `ota/status` | 1 | No | El resultado de una actualización no se puede perder; el backend es idempotente. |

## Reconexión

`adapters/mqtt_uplink.py` implementa reconexión con backoff exponencial (1 s, 2 s, 4 s... tope 60 s). Mientras está desconectado, la central sigue operando el bus ESP-NOW localmente (ver "Arranque sin uplink" en [11-firmware-central.md](./11-firmware-central.md)) pero no autoriza sesiones nuevas.
