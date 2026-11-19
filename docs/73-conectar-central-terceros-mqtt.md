# Conectar una central de terceros (Arduino u otro firmware) al servidor local

Este documento es para alguien que tiene **su propio firmware de la ESP32 Central** (por ejemplo escrito en Arduino) y necesita hacerlo hablar con el backend local de este repo para hacer pruebas. No usa nada de `firmware/central/` — solo necesita implementar un cliente MQTT que respete el protocolo descrito abajo.

No requiere desplegar nada. Basta con que la ESP32 y el servidor (tu Mac) estén en la **misma red LAN**.

## 1. Levantar el servidor local

```bash
docker compose up -d                      # Postgres + Mosquitto
pnpm --filter api db:migrate && pnpm --filter api db:seed
pnpm --filter api start:dev
```

El seed crea un sitio con `mqttSiteId = "test-site"` — ese es el `{site_id}` que aparece en todos los tópicos de abajo, en este entorno local.

## 2. Datos de conexión al broker

- **Host:** IP LAN de la máquina donde corre Docker — obtenerla con `ipconfig getifaddr en0` (Mac).
- **Puerto:** `1883` (sin TLS). En producción sería `8883` con TLS obligatorio (ver [`20-protocolo-mqtt.md`](./20-protocolo-mqtt.md) y [`60-seguridad.md`](./60-seguridad.md)), pero en local no aplica.
- **Auth:** Mosquitto corre con `allow_anonymous true` (`infra/mosquitto/mosquitto.conf`) — cualquier usuario/password es aceptado y no se valida todavía. Puede mandar algo como `central-<nombre>` / `anon`, o dejarlo vacío si su librería lo permite.
- **Client ID:** cualquiera, debe ser único en el broker.

Confirmar que la ESP y la máquina del servidor están en la misma subred (`192.168.x.x`) antes de intentar conectar.

## 3. Tópicos a usar

Base: `sites/test-site/...`

### Su central debe **publicar**:

| Tópico | Cuándo | QoS / Retained |
|---|---|---|
| `sites/test-site/central/status` | al conectar, payload `online`; configurar como **Last Will (LWT)** del cliente MQTT con payload `offline` para que el servidor detecte una caída sin polling | QoS 1, retained |
| `sites/test-site/server/auth/request` | al recibir una solicitud de carga de un cargador | QoS 1 |
| `sites/test-site/central/sessions/events` | inicio / fin / suspensión de una sesión de carga | QoS 1 |
| `sites/test-site/central/telemetry/batch` | cada 5 s, agregados de consumo | QoS 0 |

### Su central debe **suscribirse** a:

| Tópico | Contenido |
|---|---|
| `sites/test-site/central/config` | configuración del sitio (retained — la recibe apenas se suscribe, sin esperar acción del servidor) |
| `sites/test-site/server/auth/response` | respuesta de autorización a una `auth/request` |
| `sites/test-site/server/commands/stop` | orden de parada remota de un cargador |

## 4. Formato de los mensajes

Todo es **JSON** excepto `telemetry/batch` (ver más abajo).

```json
// central/status (publica)
{ "state": "online", "fw_version": "1.0.0", "uptime_s": 12345 }
```

```json
// central/config (recibe, retained)
{ "max_site_current_ma": 120000, "safety_factor": 0.9, "static_fallback_current_ma": 60000, "tariff_per_kwh": 900 }
```

```json
// server/auth/request (publica)
{ "charger_id": 12, "requested_at": "2026-09-07T10:15:00Z" }
```

```json
// server/auth/response (recibe)
{ "charger_id": 12, "authorized": true, "max_current_ma": 16000, "quota_wh": 5000 }
// o, si authorized: false:
{ "charger_id": 12, "authorized": false, "reason": "insufficient_balance" }
```

```json
// central/sessions/events (publica)
{ "charger_id": 12, "event": "finished", "total_energy_wh": 5230, "reason": "user_stopped" }
```

```json
// server/commands/stop (recibe)
{ "charger_id": 12, "reason": "admin_stop" }
```

### `telemetry/batch` — único tópico binario

No es JSON. Es un `bytearray`:

```
count(u16) │ N × [ charger_id(u16) current_ma(u16) energy_wh_delta(u16) ]
```

Ordenado por `charger_id`. Es una optimización de memoria específica de la ESP32-WROOM real (ver `docs/80-plan-de-pruebas.md`) — si el firmware de terceros solo va a probar el flujo de autorización y config, puede omitir este tópico al principio sin bloquear el resto de las pruebas.

## 5. Verificar en vivo qué está llegando al broker

Sin tocar nada del backend, para depurar qué está publicando la central de terceros:

```bash
docker compose exec mosquitto mosquitto_sub -v -t 'sites/#' -W 5
```

Y para ver si la API está recibiendo y procesando (por ejemplo tras un `POST /me/charger/start` disparado desde la PWA o con `x-user-id` en modo dev):

```bash
docker compose logs mosquitto | tail -20
```

## Diferencias con el firmware propio del repo

Este documento es puramente el contrato MQTT — no dice nada sobre ESP-NOW, que es interno entre la Central y los Cargadores/Subestación y no le concierne a nadie fuera de esa central específica (ver [`10-protocolo-espnow.md`](./10-protocolo-espnow.md) si hiciera falta). Para efectos de este documento, el firmware de terceros es una caja negra que solo necesita cumplir el contrato de tópicos y payloads de arriba.

Para el procedimiento equivalente usando el firmware propio del repo (MicroPython), ver [`72-conectar-central-al-broker.md`](./72-conectar-central-al-broker.md).
