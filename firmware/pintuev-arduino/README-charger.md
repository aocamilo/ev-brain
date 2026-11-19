# PINTU EV — Firmware Arduino del cargador (ESP32-S3 EVSE)

Reescritura de `legacy/WALLESCLAVO2.ino.txt` sobre el protocolo LAN v2 (`lib/pintuev_proto`).
Código en `src/charger/`. Compilar y flashear:

```bash
cd firmware/pintuev-arduino
pio run -e charger                 # compilar
pio run -e charger -t upload       # flashear por USB
pio device monitor -b 115200       # consola serial
```

La versión (`FW_VERSION`) se define en `platformio.ini` (`[env:charger]`) y se reporta en la telemetría y en `OTA_STATUS`.

## Estructura

| Archivo | Qué hace |
|---|---|
| `main.cpp` | `setup()`/`loop()`: orden de evaluación, salidas de seguridad, telemetría, eventos de sesión |
| `config.h` | Pines, calibración CP, tiempos, límites de corriente (heredados del legacy) |
| `evse_fsm.*` | FSM J1772 A/B1/B2/C/FALLA y cálculo de duty/relé (lógica pura) |
| `session.*` | Reglas de sesión, watchdog del maestro, pausa, cuota, sobrecorriente (lógica pura) |
| `pilot_hw.*` | Muestreo CP (2.5 ms), PWM LEDC, relé |
| `metering.*` | Driver PZEM-004T Modbus no bloqueante + contador de energía (Wh) |
| `lan_link.*` | UDP + `pintuev_proto` (HMAC, anti-replay, filtrado) |
| `ota.*` | OTA remoto (HTTP/HTTPS + SHA-256) y rollback de imagen |
| `web.*`, `web_ui.h` | Panel web local y endpoints |
| `serial_cli.*` | Consola de provisión |
| `config_store.*` | NVS (namespace `pintuev`) |
| `led.*` | LED RGB de estado |

## Provisión (obligatoria para modo esclavo)

Sin **ID** (1..4) **y** **clave LAN** (32 bytes, la misma del maestro) el cargador no opera en modo esclavo: relé abierto, CP a +12 V, LED magenta parpadeando. El modo autónomo no necesita provisión.

### En el primer arranque

El equipo genera **contraseñas aleatorias propias** (RNG de hardware) para el AP Wi-Fi y para el usuario `admin` del panel, y las guarda en NVS. Se imprimen por serial en cada arranque y con `status`: **anotarlas en una etiqueta pegada al equipo**.

```
AP: PINTUEV-CARGADOR-A1B2  clave: k7PqR2mXz9Tw
Panel: http://192.168.4.1/  admin: Hn4sYv8cQe
```

> No se derivan de la MAC: la MAC se ve por el aire (BSSID del AP), así que una clave derivada de ella se podría adivinar.

### Por serial (115200 baudios)

```
setid 2
setkey 00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff
setwifi MiRedConjunto clave-de-la-red
status
```

| Comando | Efecto |
|---|---|
| `status` | Estado completo: modo, ID, si hay clave, Wi-Fi, contraseñas AP/admin, sesión, contadores LAN, partición y rollback |
| `setid <1-4>` | ID del cargador |
| `setkey <64 hex>` | Clave LAN (nunca se muestra después) |
| `setwifi <ssid> <pass>` | Red del sitio (el SSID no puede tener espacios por serial; por web sí) |
| `clearwifi` | Olvida la red |
| `setadmin <pass>` | Contraseña admin (8-63) |
| `setappass <pass>` | Contraseña del AP (8-63, aplica al reiniciar) |
| `setcap <6-48>` | Tope de corriente del hardware en A (por defecto 32 A) |
| `reboot` | Reinicia |

`setid`/`setkey` se rechazan si hay una sesión abierta.

### Por web

Conectarse al AP `PINTUEV-CARGADOR-XXXX` y abrir `http://192.168.4.1/setup` (o la IP en la red del sitio). Escribir la contraseña admin y llenar los campos (los que se dejen vacíos no se cambian). La red Wi-Fi se configura desde el panel principal (`/`).

## Endpoints web

Las lecturas son públicas. **Todo lo que cambia estado es `POST` con HTTP Basic** (`admin` / contraseña admin). El panel manda la cabecera con `fetch()`. Con curl: `curl -u admin:CLAVE -X POST -d val=16 http://IP/setAmp`.

| Método y ruta | Auth | Modo | Descripción |
|---|---|---|---|
| `GET /` | — | ambos | Panel (dashboard del legacy adaptado) |
| `GET /setup` | — | ambos | Página de configuración |
| `GET /api` | — | ambos | Estado en JSON (nunca incluye claves ni contraseñas) |
| `POST /setAmp` `val=8\|16\|24\|32\|40` | sí | autónomo | Corriente local (se recorta al tope de hardware) |
| `POST /setPower` `state=0\|1` | sí | autónomo | Arma o detiene la carga |
| `POST /setLimit` `kwh=` y/o `horas=` | sí | autónomo | Límites de parada (0 = sin límite) |
| `GET /scanWifi` | sí | ambos | Escaneo asíncrono (`{"scanning":true}` hasta que termina) |
| `POST /setHomeWifi` `ssid,pass` | sí | ambos | Guarda la red y conecta |
| `POST /resetWifi` | sí | ambos | Olvida la red y reinicia |
| `POST /setup` `id,key,cap,appass,adminpass` | sí | ambos | Provisión |
| `POST /reboot` | sí | ambos | Reinicia (rechazado con sesión activa) |
| `POST /update` (multipart `update`) | sí | ambos | OTA local |

En modo esclavo el panel es de **solo lectura**, salvo Wi-Fi, provisión, reinicio y OTA local (que se consideran mantenimiento). `/setAmp`, `/setPower` y `/setLimit` responden 403.

## LED RGB (GPIO 48)

| Color | Significado |
|---|---|
| Rojo fijo | Sobrecorriente enclavada o falla de CP (< 3 V) |
| Magenta parpadeando | Modo esclavo **sin provisionar** |
| Amarillo parpadeando | OTA en curso (remoto o local) |
| Rojo parpadeando | Esclavo sin CMD válido del maestro (watchdog) |
| Verde fijo | Cargando (relé cerrado) |
| Verde parpadeando | Sesión abierta sin entregar energía (pausa, EV en B, esperando conexión) |
| Naranja | Vehículo conectado sin sesión |
| Azul | Standby en modo autónomo |
| Cian | Standby en modo esclavo con el maestro OK |

## Modos (GPIO 9)

- **GPIO 9 a GND, modo autónomo (wallbox)**: igual que el legacy, "plug and charge". Arranca armado y cada conexión abre una sesión local nueva. "Detener" desarma. Los límites kWh/horas cierran la sesión y desarman. Si tiene clave e ID, también envía telemetría (`mode=1`) e ignora los CMD.
- **GPIO 9 al aire, modo esclavo**: la carga la decide el maestro con `CMD`.

Se puede conmutar en caliente: la sesión abierta se cierra como `USER_STOPPED`.

## Semántica de sesión (modo esclavo)

- **Inicio**: un `CMD` con `authorize=1` y un `session_id` distinto del actual. La energía de sesión arranca en 0.
- **Pausas C→B→C** con el mismo `session_id`: no reinician la energía ni cierran la sesión.
- **Pausa por reparto**: `authorize=1` con `max_current_da < 60`. CP en DC sin PWM y relé abierto, pero la sesión sigue abierta, con la misma energía y sin `end_reason`. Al volver a ≥ 60 se rehace el handshake B1 de 100 ms y se reanuda.
- **Corriente ofrecida**: `min(max_current_da, tope de hardware NVS, 48 A)`, con duty = A/0,6 %. Se reporta en `applied_current_da`.
- **Watchdog**: si pasan `CHARGER_WATCHDOG_MS` (3 s) sin `CMD` válido, el relé se abre, el CP queda en +12 V y se levanta `TF_WATCHDOG`. La sesión queda **suspendida**: si vuelve un `CMD` con el mismo `session_id` y `authorize=1` antes de `SESSION_RESUME_WINDOW_MS` (5 min), reanuda con el mismo contador. Si la ventana vence, se cierra con `MASTER_LOST`.
- **Fin**:

  | Motivo | Cuándo |
  |---|---|
  | `USER_STOPPED` | `authorize=0`, `session_id=0` o un `session_id` distinto |
  | `UNPLUGGED` | Vuelta a A tras haber estado en B/C dentro de la sesión |
  | `QUOTA_REACHED` | Energía ≥ `quota_wh` |
  | `OVERCURRENT` | Ver abajo |
  | `MASTER_LOST` | Venció la ventana del watchdog |

  Al terminar, `last_session_id`, `last_session_energy_wh` y `end_reason` se siguen enviando en cada telemetría hasta que empieza otra sesión, y se guardan en NVS para sobrevivir reinicios. **Una sesión terminada no se reabre** aunque el maestro siga mandando `authorize=1` con ese mismo id.
- **Reinicio a media sesión**: el `session_id` abierto y el contador de inicio se guardan en NVS. Si tras el reinicio el maestro vuelve con el mismo id, la sesión continúa sin perder energía. Si llega otro id, se cierra como `FAULT`. Si el maestro no aparece en 5 min, se cierra como `MASTER_LOST`.

## Protecciones

- **Sobrecorriente relativa**: se dispara si la corriente medida supera `aplicada × 1,10 + 1 A` durante más de 2 s con el relé cerrado. Cuando la corriente ofrecida **baja**, la referencia anterior se mantiene 5 s, porque J1772 da ese margen al EV para obedecer.
- **Sobrecorriente absoluta**: más de 40 A, corte inmediato.
- La falla queda **enclavada** hasta una sesión nueva (en autónomo, hasta pulsar "Iniciar").
- Con el PZEM caído no se juzga la sobrecorriente, porque las medidas son estimadas.
- **Falla de CP**: tensión < 3 V (corto CP-PE o diodo ausente). Relé abierto y estado `FAULT` en la telemetría.
- Las **salidas** (relé y CP) se recalculan en cada vuelta del loop. Al cortar, el relé se abre antes de tocar el PWM.

## Energía

- Llevada en **Wh** a partir del registro de energía del PZEM (resolución de 1 Wh). La telemetría la envía en Wh enteros (sesión y total).
- Si el PZEM no responde 3 veces seguidas y el relé está cerrado, la energía se estima con 220 V × corriente ofrecida (respaldo del legacy) y se marca `TF_ESTIMATED`.
- El total se guarda en NVS cada 60 s mientras carga y al cerrar cada sesión.
- En el primer arranque se migran `kwh_total` y la red Wi-Fi guardada desde el namespace `evse_data` del legacy.

## OTA

### Remota (ordenada por el maestro con `OtaPayload`)

1. Se rechaza con `REJECTED_BUSY` si hay una sesión abierta o un vehículo en B/C.
2. Descarga `url` (http o https) con `HTTPClient` y escribe con `Update` mientras calcula el SHA-256 (mbedtls). Comprueba `Content-Length` y los bytes recibidos contra `size`.
3. Solo hace `Update.end(true)` si el hash coincide. Si no, `Update.abort()` y `FAILED`.
4. Manda `OTA_STATUS`: `DOWNLOADING` cada ~10 %, `SUCCESS` antes de reiniciar y `FAILED` con `error_code`.
5. Durante la descarga el relé está abierto y el CP en +12 V. La descarga avanza por bloques en el loop. Solo la conexión inicial TCP/TLS bloquea, de 1 a 3 s.

**HTTPS usa `setInsecure()`**, es decir, no valida el certificado. La integridad no depende de TLS: el `sha256` y el `size` viajan dentro de la trama OTA autenticada por HMAC con la `lan_key`, y solo se activa una imagen cuyo hash coincide.

Idempotencia:
- Si se repite la orden con el mismo `ota_id`, se re-emite el resultado anterior sin reintentar. Para reintentar hay que usar un `ota_id` nuevo.
- Si la `version` pedida ya es la que corre, se responde `SUCCESS` sin descargar.

| `error_code` | Significado |
|---|---|
| `> 0` | `Update.getError()` (`UPDATE_ERROR_*`) |
| `-1` | Petición inválida (url no http(s), `size` 0 o mayor que la partición) |
| `-3` | El tamaño no coincide |
| `-4` | El SHA-256 no coincide |
| `-5` | Sin datos durante 15 s |
| `-6` | El servidor cerró antes de terminar |
| `-21..-31` | Error de conexión de `HTTPClient` (`-(20 - HTTPC_ERROR_x)`) |
| `-100..-599` | Estado HTTP distinto de 200 (`-status`) |

### Local (`POST /update`)

- Requiere la auth admin.
- No exige SHA ni tamaño, porque la sube un humano autenticado en sitio.
- Se rechaza (409) con sesión abierta o vehículo conectado.

### Rollback

El core Arduino 3.3.x trae `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=1`, así que el firmware sobreescribe `verifyRollbackLater()` para devolver `true` y la imagen nueva queda en `PENDING_VERIFY`. Se marca válida con `esp_ota_mark_app_valid_cancel_rollback()` cuando está sana:

- **Esclavo provisionado**: al recibir el primer `CMD` válido del maestro.
- **Autónomo o sin provisionar**: tras 60 s de funcionamiento.

Si no está sana a los 120 s, `esp_ota_mark_app_invalid_rollback_and_reboot()` vuelve a la imagen anterior. Aplica a la OTA remota y a la local.

> El rollback depende del **bootloader** grabado en la placa, que la OTA no cambia. Flashear al menos una vez por USB con este proyecto (`-t upload`) garantiza un bootloader con rollback habilitado.

## Qué cambió respecto a WALLESCLAVO2 y por qué

| Legacy | Ahora | Por qué |
|---|---|---|
| Structs UDP propios sin autenticación (`ComandoMaestro`, `DatosCargador`) | `pintuev_proto` v2: HMAC-SHA256 truncado, anti-replay con `(boot_ctr, seq)`, `boot_ctr` persistido | Cualquiera en la LAN podía autorizar cargas. Además, los structs duplicados causaron el bug PWM-vs-amperios de WALLESCLAVO1 |
| `#define ID_CARGADOR 2` en compilación | ID y `lan_key` en NVS (serial o web). Sin ellos, modo esclavo inhabilitado | Un solo binario para todos los cargadores |
| Sin watchdog del maestro: si el maestro caía, seguía cargando | Corte a los 3 s sin `CMD` válido, sesión suspendida y reanudable 5 min | Failsafe eléctrico |
| La sesión nacía al entrar en C: cada pausa C→B→C ponía la energía a 0 | La sesión nace de la autorización (`session_id`) | Facturación correcta |
| Fin de sesión implícito y sin motivo | `end_reason` y `last_session_*` en la telemetría hasta la siguiente sesión | El maestro no puede perder el cierre |
| Corriente = porcentaje PWM × 0,6 enviado por el maestro | `max_current_da` en dA, recortado al tope de hardware NVS; se reporta la corriente aplicada | Unidades explícitas y tope físico local |
| Sobrecorriente solo > 40 A | Relativa (×1,10 + 1 A, > 2 s) + absoluta 40 A, enclavada hasta una sesión nueva | Detecta un EV que no obedece al PWM |
| Energía en kWh `double`/`float` | Wh enteros, guardados cada 60 s y al cerrar sesión | Formato del protocolo, sin pérdidas |
| Librería PZEM bloqueante (hasta 100 ms por lectura, más con el PZEM desconectado) | Driver Modbus propio no bloqueante | No retrasa el debounce de 30 ms del CP |
| El CP solo se leía con la carga "activa" | El CP se lee siempre | El maestro necesita saber si hay un EV conectado antes de autorizar |
| AP con clave fija `pintuev123`, endpoints GET sin auth | Claves aleatorias por equipo, POST + Basic auth, web de solo lectura en esclavo | Cualquiera cerca podía controlar el cargador o flashearlo |
| `/update` sin auth ni restricciones | Auth + rechazo con EV conectado o sesión + rollback | Evita flasheos maliciosos o a media carga |
| OTA remota inexistente | `OtaPayload` con SHA-256 y `OTA_STATUS` | Actualización de flota desde el servidor |
| `scanNetworks()` síncrono (2-3 s con el loop congelado) | Escaneo asíncrono | Las salidas de seguridad se siguen evaluando |
| Sin estado de falla del CP | `FALLA` con < 3 V | Corto CP-PE o diodo ausente |

Lo que **no** cambió: pines, fórmula de reconstrucción CP (`v·5,545 + 0,7`, filtro 60/40), muestreo de pico de 2,5 ms, umbrales con histéresis, debounce de 30 ms, PWM directo de 1 kHz y 10 bits, handshake B1 de 100 ms, retardo de relé de 100 ms en C, relé activo en LOW, historial de las últimas 10 sesiones y el diseño del panel.
