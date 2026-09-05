# Conectar la ESP32 Central al broker (verificación real)

Este documento registra el procedimiento y el resultado de la primera vez que la ESP32 Central se conectó de verdad a un backend real — WiFi real, ESP-NOW real, MQTT real, Postgres real — cerrando el círculo de todo lo construido hasta ahora. Sirve como referencia repetible para la próxima vez que haga falta (nueva placa, red distinta, broker distinto).

## Requisitos previos

- Docker Desktop corriendo, con `docker compose up -d` levantado desde la raíz del repo (Postgres + Mosquitto).
- `pnpm --filter api db:migrate && pnpm --filter api db:seed` corridos al menos una vez.
- La ESP32 Central con MicroPython y el firmware ya desplegados (ver `firmware/central/README.md`), y con el WiFi ya configurado (ver [`71-configurar-wifi-central.md`](./71-configurar-wifi-central.md)).
- El Mac y la ESP32 en la misma red LAN.

## Procedimiento

### 1. Confirmar que Mac y central están en la misma subred

```bash
ipconfig getifaddr en0
```

En esta verificación: Mac en `192.168.40.13`, central en `192.168.40.9` — mismo `192.168.40.0/24`.

### 2. Apuntar la central al broker

Editar `firmware/central/config.json` (no versionado, tiene secretos):

```json
{
  "mqtt_host": "<IP LAN del Mac>",
  "mqtt_port": 1883,
  "mqtt_tls": false,
  "mqtt_user": "central-test-site",
  "mqtt_password": "anon"
}
```

Mosquitto en este recorte corre con `allow_anonymous true` (ver `infra/mosquitto/mosquitto.conf`) — el usuario/clave se mandan pero no se validan todavía.

```bash
cd firmware/central
mpremote connect /dev/cu.usbserial-XXXX fs cp config.json :config.json
mpremote connect /dev/cu.usbserial-XXXX reset
```

### 3. Confirmar la conexión

```bash
docker compose logs mosquitto | tail -20
```

Debe aparecer `New client connected ... as test-site (... u'central-test-site')`.

### 4. Levantar la API y confirmar el `config` retained

```bash
pnpm --filter api start:dev
```

Debe loguear `config publicada (retained) para todos los sitios`. Confirmar con:

```bash
docker compose exec mosquitto mosquitto_sub -v -t 'sites/#' -W 3
```

### 5. Disparar una carga real

Desde que la API tiene login real con Better Auth (ver [`32-api-y-tiempo-real.md`](./32-api-y-tiempo-real.md)), el atajo `x-user-id` solo funciona si la API arrancó con `AUTH_DEV_HEADER=true` — nunca en producción:

```bash
AUTH_DEV_HEADER=true pnpm --filter api start:dev
curl -XPOST http://localhost:3000/me/charger/start -H "x-user-id: <uuid del residente del seed>"
```

Sin ese flag, el mismo flujo se dispara desde la PWA (`pnpm --filter web dev`, login por email + OTP — el código sale en el log de la API con `AUTH_OTP_TRANSPORT=log`) haciendo clic en "Iniciar carga" en `/app`.

## Resultado de esta verificación

Todo lo siguiente se comprobó con la ESP32 Central física, no en simulación:

- **WiFi real**: conectó a `ArangoEscobar_2.4` (la ESP32 solo ve redes de 2.4 GHz — ver [`71-configurar-wifi-central.md`](./71-configurar-wifi-central.md)), IP `192.168.40.9`.
- **MQTT real**: conectó al broker como `test-site`, autenticado con `central-test-site`. `LWT` observado en la práctica (no probado deliberadamente desconectando el USB): durante el ciclo de diagnóstico, una conexión que quedó obsoleta expiró por keepalive (`"Client test-site has exceeded timeout, disconnecting"` en los logs de Mosquitto) y el broker publicó `{"state":"offline"}` retained como corresponde — mismo mecanismo que dispararía al apagar la central de verdad, solo que disparado por timeout en vez de por una desconexión física deliberada.
- **`config` retained real**: la API publicó `{"max_site_current_ma":120000,"safety_factor":0.9,"static_fallback_current_ma":60000,"tariff_per_kwh":900}` — `safety_factor` como número JSON, no string (hallazgo #10 de `docs/80-plan-de-pruebas.md`).
- **Autorización real de punta a punta**: `POST /me/charger/start` → la API validó saldo real, creó la sesión en Postgres, publicó `auth/response` real → la central lo recibió y procesó. Confirmado con la respuesta HTTP `{"authorized":true,"maxCurrentMa":16000,"quotaWh":50555}`.
- **Failsafe real bajo condición real**: sin un cargador físico conectado (`charger_id` sin `JOIN`), la central intentó `AUTH_GRANT` por ESP-NOW y absorbió el fallo sin caerse — validación en vivo del fix de la Fase 0 (`EspNowDownlink.send` ya no lanza `KeyError`). La central siguió corriendo con normalidad, heap estable (~99.6 KB libres), heartbeat continuo durante los ~100+ segundos de observación posteriores.

Dos bugs de hardware más aparecieron y se corrigieron en el camino (ver el detalle completo en `docs/80-plan-de-pruebas.md`, sección "Hallazgos del primer arranque real"):

- `wlan.config(channel=...)` no es válido con la interfaz STA ya conectada.
- El módulo `espnow` de MicroPython exige registrar hasta la MAC de broadcast como peer antes de poder enviarle — y el pool LRU de unicast bajó de 20 a 19 para dejarle espacio permanente (el límite real de ESP-IDF es 20 peers **en total**).

## Límite conocido de esta verificación

Sin una segunda ESP32 con el firmware del cargador (Arduino existente, aún sin migrar) o sin `firmware/simulator/esp32_fleet_firmware.py` (escrito pero **sin verificar en hardware**, ver su propio encabezado), no hay forma de comprobar el `AUTH_GRANT` llegando realmente a un cargador físico ni el ciclo completo de `SET_LIMIT`/`SET_LIMIT_ACK`/`TELEMETRY` sobre ESP-NOW real. Eso queda para cuando haya un segundo dispositivo disponible.

**Actualización**: el firmware del cargador ya se migró a MicroPython (`firmware/charger/`) y este límite quedó parcialmente cerrado — ver [`docs/42-cargador-verificacion-manual.md`](./42-cargador-verificacion-manual.md). Con la segunda ESP32 física se confirmó el descubrimiento de canal, `JOIN`/`JOIN_ACK`, y un `AUTH_GRANT` real llegando por el aire tras una autorización REST real. Lo que sigue pendiente es específicamente lo que depende de una señal J1772 real (el circuito del Control Pilot no está conectado/alimentado todavía): `PLUG_EVENT` real, cierre de relés, `SET_LIMIT` en un rebalanceo con más de un cargador, y las pruebas de failsafe con la Central apagada.
