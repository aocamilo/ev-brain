# Operación y despliegue

## Firmware (ESP32 Central)

- **Flasheo inicial**: `esptool` (ya disponible en el entorno de desarrollo) para grabar MicroPython + el firmware de la aplicación.
- **Despliegue de actualizaciones durante desarrollo**: `mpremote` para copiar archivos y usar el REPL sin desmontar el chip.
- **Producción**: actualización remota (OTA) desde el panel de admin — ver [Actualización remota de firmware (OTA)](#actualización-remota-de-firmware-ota).
- **Frozen bytecode**: en la fase 8 del firmware, los módulos de `core/` y `proto/` se compilan como frozen bytecode dentro del firmware MicroPython (vía `manifest.py`), liberando heap que de otro modo ocuparía el bytecode interpretado.

## Backend / infraestructura

> **Paso a paso de producción (Hetzner + docker compose): [76-despliegue-produccion.md](./76-despliegue-produccion.md).**

- Broker MQTT (EMQX o Mosquitto) con TLS, desplegado junto con la API.
- PostgreSQL gestionado o en contenedor, con backups regulares (política a definir).
- La API NestJS y el broker se containerizan con Docker (ya disponible en el entorno) para desarrollo local reproducible; el plan de despliegue en producción (proveedor cloud, orquestación) se decide en el plan de implementación del backend.

## Aprovisionamiento de un conjunto nuevo

1. Super admin da de alta el conjunto en la app (`site_id`, límite de carga, tarifa).
2. Se generan credenciales MQTT y clave de sitio (HMAC) para ese conjunto.
3. Se flashea la ESP32 Central con el firmware y se graba `site_id` + credenciales por serial (nunca por WiFi/ESP-NOW).
4. Se conecta la central al WiFi del conjunto; publica `status: online`; recibe `config` retained.
5. Cada cargador nuevo, al primer arranque, se registra vía `JOIN`/`JOIN_ACK` — el administrador del conjunto lo asocia a un residente desde la PWA usando su `device_uid`.

## Monitoreo

El estado `online`/`offline` de cada central (vía LWT MQTT) es la señal operativa principal para detectar conjuntos caídos. Alarmas de sub estación se reenvían sin transformar (ver [13-firmware-subestacion.md](./13-firmware-subestacion.md)) para que el equipo de operación las atienda. El detalle de dashboards de monitoreo se define junto con la PWA de administración.

## Actualización remota de firmware (OTA)

Flujo (panel de admin → *Firmware y dispositivos*, ruta `/admin/firmware`):

1. **Subir release**: `POST /admin/firmware/releases` (multipart: `file`, `target` = `central|charger`, `version`, `notes`). El servidor rechaza imágenes > 4 MB o que no empiecen con el byte mágico ESP32 `0xE9`, calcula el `sha256` y guarda el binario en disco (`FIRMWARE_STORAGE_DIR`). `(target, version)` es único.
2. **Enviar actualización**: `POST /admin/sites/:siteId/ota` con `{ releaseId, chargerId? }`. Se crea una fila `OtaDeployment` por dispositivo destino (central, un cargador, o todos los cargadores registrados — en ese caso un único comando MQTT con `charger_id: 0` y todas las filas comparten el `ota_id`) y se publica `server/ota/command` ([20-protocolo-mqtt.md](./20-protocolo-mqtt.md)).
3. **Descarga**: el dispositivo baja `GET /firmware/releases/:id/binary?exp&sig` — ruta pública, sin sesión; la autorización es la firma HMAC-SHA256 sobre `"{releaseId}.{exp}"` con `FIRMWARE_URL_SECRET`, válida ~1 h. Firma inválida/vencida → 403.
4. **Seguimiento**: la central reporta `central/ota/status`; el panel consulta `GET /admin/sites/:siteId/ota` y `GET /admin/sites/:siteId/devices` cada 2 s (versiones vía `central/inventory`, lecturas en vivo vía `central/telemetry/detail`).

Variables de entorno de la API (ver `apps/api/.env.example`):

| Variable | Uso |
|---|---|
| `FIRMWARE_STORAGE_DIR` | Directorio de binarios (default `./var/firmware`, relativo al cwd de la API). Detrás de `FirmwareStoragePort`: migrar a S3 = otro adaptador. |
| `FIRMWARE_URL_SECRET` | Secreto HMAC de los links (`openssl rand -hex 32`). Vacío → secreto aleatorio por proceso: los links mueren al reiniciar la API. |
| `PUBLIC_API_BASE_URL` | Base con la que se arma el link **tal como la ve la central**. |

**El link debe ser alcanzable desde la LAN del conjunto.** La central no resuelve `localhost` ni (en general) el hostname de la máquina de desarrollo: usar la IP de LAN del servidor, p. ej. `PUBLIC_API_BASE_URL=http://192.168.1.10:3000`, y verificar desde otro equipo de la misma red con `curl -I` sobre un link recién emitido. Con `http://` el binario viaja sin cifrar dentro de la LAN; la integridad la garantiza el `sha256` del comando (que llega por MQTT), no el transporte. En producción, servir la descarga por HTTPS.

Un dispositivo cargando puede responder `rejected_busy`; reintentar más tarde con una nueva orden (cada orden emite un `ota_id` y un link nuevos).

