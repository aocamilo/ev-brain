# Firmware PINTU EV (Arduino, ESP32-S3): maestro + cargadores

Este documento junta en un solo lugar la versión 2 del firmware Arduino de PINTU EV (`firmware/pintuev-arduino/`). Sale del código original que nos pasaron (`legacy/MAESTROS31`, `legacy/WALLESCLAVO1/2`) y queda integrada con este servidor. Los detalles de cada equipo están en `firmware/pintuev-arduino/README-master.md` y `README-charger.md`.

## Arquitectura

```
 Servidor ev-brain  ◀── MQTT sites/{site}/... ──▶  MAESTRO (ESP32-S3)
 (API + admin + PWA)     (docs/20-protocolo-mqtt)       │  UDP LAN v2 (HMAC + anti-replay)
        ▲                                               ▼  :8889 CMD / :8888 TELEMETRY
        └──── descarga OTA firmada (HTTP/S) ─────  CARGADOR 1..4 (ESP32-S3 EVSE)
```

- Entre maestro y cargadores el protocolo es `lib/pintuev_proto/` y es la única fuente de verdad. Ambos firmwares compilan con el mismo header.
- El maestro implementa el mismo contrato MQTT que la central MicroPython. Por eso funcionan sin cambios los casos de uso existentes: autorizar, parar, liquidar, telemetría, config y status.
- Tópicos nuevos: `central/inventory`, `central/telemetry/detail`, `server/ota/command` y `central/ota/status`. La página **Admin → Firmware** los usa.

## Qué se corrigió respecto al código original

| Problema en v1 | Ahora |
|---|---|
| UDP sin autenticación: cualquiera en la WiFi autorizaba carga | Las tramas llevan HMAC-SHA256 con la `lan_key` del sitio y anti-replay (`boot_ctr`, `seq`) |
| El cargador seguía cargando si el maestro moría | Watchdog de 3 s: corta. Si vuelve la misma `session_id` dentro de 5 min, retoma |
| La energía de sesión se reiniciaba en cada pausa C→B→C | La sesión está atada a la autorización (`session_id`), no al estado C |
| No se aplicaba `quota_wh` | El cargador corta al alcanzar la cuota (`quota_reached`) |
| Sobrecorriente fija en 40 A | Relativa a la corriente asignada (+10 % +1 A sostenido), más un tope absoluto |
| El esclavo 1 leía el PWM como amperios | Un solo struct compartido; la corriente viaja en deciamperios |
| `ID_CARGADOR` compilado, clave AP `pintuev123`, web y `/update` sin login | ID y claves en NVS; contraseñas únicas por equipo; Basic auth; POST para cambios |
| Sin LWT, QoS 0, sin TLS | espMqttClient con LWT, QoS 1 y TLS (8883) |
| Sin actualización remota | OTA remoto verificado con sha256 y rollback automático |

## Probar contra el servidor local

1. **Servidor:** seguir `docs/73` (`docker compose up -d`, migrar, seed, `pnpm --filter api start:dev`). En `apps/api/.env` definir:
   - `PUBLIC_API_BASE_URL=http://<IP-LAN-del-Mac>:3000`, porque los equipos descargan el firmware desde ahí;
   - `FIRMWARE_URL_SECRET=<cualquier string largo>`.
2. **Compilar y flashear por USB (solo la primera vez).** Esto deja instalado el bootloader con soporte de rollback.
   ```bash
   cd firmware/pintuev-arduino
   pio run -e master  -t upload --upload-port /dev/cu.usbmodemXXXX
   pio run -e charger -t upload --upload-port /dev/cu.usbmodemYYYY
   pio device monitor
   ```
3. **Maestro.** El monitor serial muestra la `lan_key` y la clave admin.
   - Configurar la WiFi en el AP `PINTUEV-MAESTRO-SETUP`.
   - En `http://pintuev.local` cargar: broker = IP del Mac, 1883, sitio `test-site`, usuario `central-<nombre>`, clave `anon`.
4. **Cada cargador** (GPIO 9 al aire = modo esclavo). Por serial: `setid 1`, `setkey <lan_key>`, `setwifi <ssid> <pass>`. También se puede hacer desde su página de setup.
5. **Registrar los cargadores** en el admin con `chargerId` 1..4 (el mismo ID de la LAN) y asignarlos a residentes.
6. **Flujo normal:**
   - El residente presiona "Iniciar" en la PWA.
   - El servidor envía `auth/response`; el maestro abre la sesión y manda el CMD al cargador.
   - Al enchufar, el carro carga.
   - Al parar desde la PWA, desenchufar o agotar la cuota, el maestro publica `finished` y el servidor liquida.
   - Para depurar: `docker compose exec mosquitto mosquitto_sub -v -t 'sites/#'`, o en Admin → Actividad MQTT.
7. **OTA:**
   - Compilar con una `FW_VERSION` nueva en `platformio.ini`.
   - Subir `.pio/build/<env>/firmware.bin` en Admin → Firmware.
   - Pulsar "Actualizar" sobre el maestro o sobre los cargadores. El progreso se ve en la tabla de despliegues.
   - Un cargador con sesión activa o con el carro conectado responde `rejected_busy`.

Por defecto, enchufar el carro **no** pide autorización: la carga se inicia desde la PWA (`docs/50`). Si se quiere "enchufar y cargar", activar `auto_request_on_plug` en el panel del maestro.

## Estado y pendientes

- Verificado: compilan los dos firmwares (`pio run`). Pasan los tests de API (unit, integración, e2e) y el typecheck y lint de web. La lógica de sesión y la máquina J1772 del cargador se probaron en el computador.
- **No probado en hardware:** la calibración del CP, el relé, el cableado del PZEM, y el flujo completo maestro ↔ cargador ↔ servidor. Es lo primero que hay que hacer con los equipos.
- Pendiente:
  - adaptador S3 para guardar los binarios;
  - firma de binarios con Secure Boot v2.

## v2.1: medidor de acometida y DLM (de legacy/MAESTROS3)

La versión que nos pasaron después (`legacy/MAESTROS3.ino.txt`) agregó al maestro 2–3 PZEM-004T midiendo la acometida y una gestión dinámica de carga (DLM) por kVA del transformador. En v2 se portó así:

- **Mismo cableado:** L1 RX16/TX17 (Serial1), L2 RX18/TX8 (Serial2), L3 RX13/TX14 (Serial1, alternado con L1). La lectura corre en una tarea propia (`grid.cpp`) para no frenar el CMD de 250 ms a los cargadores.
- **Activación:** panel del maestro → "Red eléctrica" (o serial `grid 2` / `grid 3`). Por defecto está apagado (`grid 0`), y el presupuesto sigue siendo el fijo del servidor.
- **Capacidad:** en amperios por línea, desde el servidor (`site_capacity_ma` en `central/config`; hoy se fija con `pnpm provision site --capacity-a`). Para pasar de kVA del trafo: monofásico 240 V → `kVA × 1000 / 240`; trifásico 208 V → `kVA × 1000 / (√3 × 208)`.
- **Diferencias con MAESTROS3, a propósito:**
  - Si un PZEM no responde, MAESTROS3 lo cuenta como 0 kVA (red "libre" → los cargadores suben). En v2 el presupuesto baja al de respaldo (`static_fallback_current_ma`).
  - En vez de pasos fijos por exceso de kVA, el presupuesto es `I_EV + min_línea(capacidad × factor − I_línea)`: baja de inmediato y sube a 2 A/s, sin depender de que el carro ya haya aplicado el PWM anterior.
  - Se reparte con el algoritmo de siempre (FIFO, mínimo 6 A, pausas), no recortando a todos por igual.
- **Telemetría:** `central/grid` cada 5 s → tarjeta "Red eléctrica" en Admin → Firmware.
- **Servidor por defecto:** un maestro recién flasheado ya apunta a producción (`65-108-241-112.sslip.io:8883`, TLS, CA embebida en `src/master/default_ca.h`). En sitio solo falta poner sitio, usuario (= sitio) y clave. Al cambiar de dominio: `platformio.ini` (`PINTUEV_DEFAULT_MQTT_HOST`) y, si cambia la CA, `scripts/update-default-ca.sh`.

## Equipo individual (env `individual`)

Para el cliente con **un solo cargador** y sin maestro aparte (monitoreo y cobro desde el servidor). El mismo ESP32-S3 del cargador corre el firmware del cargador **y** el del maestro (`src/individual/main.cpp`). Entre ambos va el protocolo LAN v2 de siempre (HMAC + anti-replay), por un transporte en memoria (`lib/pintuev_proto/src/pintuev_loopback.*`) en vez de UDP. No hay una segunda implementación de sesiones, MQTT ni OTA.

| | Unidad (maestro + esclavos) | Individual |
|---|---|---|
| Hardware | 1 maestro + 1..4 cargadores | 1 cargador |
| Firmware | `pio run -e master` / `-e charger` | `pio run -e individual` |
| Servidor | un "sitio" con N cargadores | un "sitio" con el cargador **1** |
| WiFi | portal del maestro + `setwifi` en cada cargador | `setwifi` (o el panel del cargador en su AP) |
| Panel servidor MQTT | `http://pintuev.local` | `http://<ip>:8080` (el `:80` es el panel del cargador) |
| Consola | una por equipo | la del cargador; `m <cmd>` va al maestro (`m status`, `m setsite <id>`, `m setpass <clave>`) |
| Inicio de carga | app, o al enchufar si está activado | **al enchufar** (pide autorización al servidor) |
| Sin servidor | no inicia (salvo modo local) | a los 20 s carga igual, como sesión **local** que no se cobra. Si el servidor responde "no autorizado", NO carga |
| OTA remoto | central y cargadores por separado | se actualiza como **central** con el `.bin` del env `individual`. Una imagen de cargador suelto se rechaza (`error -200`) |
| Medidor de acometida | opcional (`grid 2/3`) | no disponible (el UART es del PZEM del cargador) |

**Alta de un cliente individual** (en el servidor, `infra/prod`):

```bash
docker compose exec api pnpm provision site --site-id casa-perez --name "Casa Pérez" --max-a 36 --capacity-a 40
docker compose exec api pnpm provision user --site-id casa-perez --email cliente@gmail.com --name "Juan Pérez"
./scripts/mqtt-add-site.sh casa-perez     # clave para el panel :8080 del equipo
```

Luego, en el admin, registrar el cargador **ID 1** (32 A) y asignarlo al cliente. En el equipo: `setwifi <red> <clave>`, y en `http://<ip>:8080` poner sitio y clave (el host, el TLS y la CA ya vienen de fábrica).

Notas:
- Sin config del servidor (equipo nuevo y nunca conectado), la carga local usa el presupuesto de respaldo de 16 A. Una vez que recibió la config, usa el tope del sitio.
- El ID y la clave LAN del cargador se fijan solos en cada arranque (ID 1 + clave del maestro interno). Cambiarlos con `setid`/`setkey` corta el enlace hasta reiniciar.
