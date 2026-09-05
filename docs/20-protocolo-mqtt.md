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

sites/{site_id}/server/auth/request
sites/{site_id}/server/auth/response
sites/{site_id}/server/commands/stop
sites/{site_id}/server/config/update
```

`{site_id}` es el UUID del conjunto. Los permisos del broker (ACL) restringen a cada central a publicar/suscribirse únicamente bajo su propio `site_id`.

## Mensajes

### `sites/{site_id}/central/status` (central → servidor, retained, QoS 1)

Publicado al conectar (`online`) y como **Last Will** (`offline`) si la conexión se cae de forma anómala.

```json
{ "state": "online", "fw_version": "1.0.0", "uptime_s": 12345 }
```

### `sites/{site_id}/central/config` (servidor → central, retained, QoS 1)

Configuración de carga máxima (punto 1 de los requisitos). Al ser `retained`, una central que reinicia la recibe inmediatamente al suscribirse, sin esperar acción del servidor.

```json
{ "max_site_current_ma": 120000, "safety_factor": 0.9, "static_fallback_current_ma": 60000, "tariff_per_kwh": 900 }
```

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

### `sites/{site_id}/server/commands/stop` (servidor → central, QoS 1)

Parada remota de un cargador específico (punto 6).

```json
{ "charger_id": 12, "reason": "admin_stop" }
```

### `sites/{site_id}/central/substation` y `sites/{site_id}/central/alarms` (central → servidor)

Reenvío de lo recibido de la sub estación (punto 7), sin transformar.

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

## Reconexión

`adapters/mqtt_uplink.py` implementa reconexión con backoff exponencial (1 s, 2 s, 4 s... tope 60 s). Mientras está desconectado, la central sigue operando el bus ESP-NOW localmente (ver "Arranque sin uplink" en [11-firmware-central.md](./11-firmware-central.md)) pero no autoriza sesiones nuevas.
