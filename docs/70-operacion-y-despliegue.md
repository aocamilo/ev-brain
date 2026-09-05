# Operación y despliegue

## Firmware (ESP32 Central)

- **Flasheo inicial**: `esptool` (ya disponible en el entorno de desarrollo) para grabar MicroPython + el firmware de la aplicación.
- **Despliegue de actualizaciones durante desarrollo**: `mpremote` para copiar archivos y usar el REPL sin desmontar el chip.
- **Producción**: a definir si se requiere OTA (over-the-air) dado que las centrales están en cuartos técnicos de difícil acceso — es un candidato fuerte para una fase posterior, pero **no** es parte del alcance de la primera implementación.
- **Frozen bytecode**: en la fase 8 del firmware, los módulos de `core/` y `proto/` se compilan como frozen bytecode dentro del firmware MicroPython (vía `manifest.py`), liberando heap que de otro modo ocuparía el bytecode interpretado.

## Backend / infraestructura (fase posterior)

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
