# PINTU EV — Firmware del maestro / central (Arduino, ESP32-S3)

Firmware de la central que coordina hasta `MAX_CHARGERS` (4) cargadores por LAN (UDP, protocolo v2 de `lib/pintuev_proto`) y habla con el servidor por MQTT ([`docs/20-protocolo-mqtt.md`](../../docs/20-protocolo-mqtt.md)). Reemplaza a `legacy/MAESTROS31.ino.txt`.

```
cd firmware/pintuev-arduino
pio run -e master                 # compilar
pio run -e master -t upload       # flashear por USB
pio device monitor -b 115200      # consola serial (comandos de recuperación)
```

## Estructura (`src/master/`)

| Archivo | Responsabilidad |
|---|---|
| `main.cpp` | `setup()`/`loop()`: WiFiManager, mDNS/NetBIOS, NTP, watchdog del loop, orden de los módulos. |
| `app_config.h` | Constantes de aplicación (timeouts de sesión, reparto, MQTT, OTA). Las del protocolo LAN están en `pintuev_proto.h`. |
| `storage.*` | NVS (namespace `pintuev`): ajustes, `lan_key`, `boot_ctr`, config del sitio, sesiones activas, outbox de `finished`, OTA pendiente. |
| `lan.*` | UDP 8888/8889, tramas v2 con HMAC + `ReplayGuard`, registro de cargadores (IP, online), envío de CMD cada 250 ms. |
| `sessions.*` | Autorizaciones, ciclo de vida de sesión, eventos, reparto de carga, `auth/request` automático. |
| `uplink.*` | Cliente MQTT (espMqttClient, tarea propia), backoff, LWT, despacho de mensajes. |
| `reports.*` | `telemetry/batch` (binario), `telemetry/detail` y `inventory`. |
| `ota.*` | OTA del maestro (HTTP(S) + SHA-256 + rollback) y reenvío de OTA a cargadores. |
| `web.*`, `web_ui.h` | Panel web (HTML en PROGMEM) y API JSON. |
| `cli.*` | Comandos por serial. |

## Puesta en marcha

1. **Flashear** y abrir el monitor serial. En el primer arranque se imprime:
   - `lan_key=<64 hex>`: clave LAN del sitio, generada con `esp_fill_random` (RNG por hardware con la radio encendida).
   - `Web: usuario 'admin', clave por defecto '<10 caracteres>'`: única por equipo. Se vuelve a imprimir en cada arranque hasta que la cambie.
2. **WiFi**: si no hay red guardada se abre el AP `PINTUEV-MAESTRO-SETUP`, **protegido con la clave admin** (así nadie que pase cerca puede reconfigurar el WiFi). El portal se cierra a los 180 s y el equipo reinicia.
3. **Panel web**: `http://pintuev.local/` (o la IP), usuario `admin`. Cambie la clave en "Administración" (mínimo 8 caracteres; también es la clave del AP de configuración).
4. **Servidor (MQTT)**: en "Servidor central" cargue host, puerto, `mqtt_site_id`, usuario/contraseña y TLS. Al guardar, el maestro reinicia, porque el cliente MQTT se arma al arrancar. Para el entorno local de [`docs/73`](../../docs/73-conectar-central-terceros-mqtt.md): host = IP del Mac, puerto 1883, sin TLS, sitio `test-site`, usuario `central-<nombre>`, contraseña `anon`.
   - **TLS (8883)**: pegue la CA del broker en PEM. Sin CA, el maestro **no conecta**, salvo que marque "TLS sin verificar certificado". Esa opción es solo para pruebas.
   - La contraseña MQTT nunca se devuelve al navegador. Si deja el campo vacío al guardar, se conserva la que estaba.

### Provisionar los cargadores con la `lan_key`

Cada cargador necesita la misma `lan_key` (64 hex) en su NVS (`pintuev`/`lan_key`). Sin ella, el cargador no entra en modo esclavo. La clave se ve en el panel web (tarjeta "Clave LAN") y por serial con `showkey`. El método de carga en el cargador lo documenta su firmware (`src/charger/`).

`factoryreset` **borra la `lan_key`** y genera una nueva en el siguiente arranque, así que después hay que reprovisionar todos los cargadores. El `boot_ctr` se conserva a propósito: si volviera a 0, los cargadores rechazarían las tramas del maestro por anti-replay.

### Comandos por serial (115200, fin de línea `\n`)

| Comando | Efecto |
|---|---|
| `status` | Estado de WiFi/MQTT, presupuesto y una línea por cargador (estado, corriente, IP, sesión, rechazos HMAC/replay). |
| `setpass <p>` | Nueva clave admin (8–32). |
| `setsite <id>` | Cambia `mqtt_site_id` y reinicia. |
| `setbroker <host> <port>` | Cambia el broker y reinicia (`setbroker - 0` borra el servidor y deja el equipo en modo local). |
| `showkey` | Imprime la `lan_key`. |
| `factoryreset` | Borra la NVS de la app (incluye `lan_key`) y el WiFi, y reinicia. |

## Tópicos MQTT

Base: `sites/{mqtt_site_id}/` (por defecto `test-site`). Client ID: `pintuev-central-<3 últimos bytes de la MAC>`.

| Tópico | Dir. | QoS / ret. | Payload |
|---|---|---|---|
| `central/status` | → | 1, retained, **LWT** | Al conectar: `{"state":"online","fw_version","uptime_s"}`. LWT: `{"state":"offline"}` |
| `central/config` | ← | 1, retained | `{"max_site_current_ma","safety_factor","static_fallback_current_ma","tariff_per_kwh"}`. Se persiste en NVS. |
| `server/auth/request` | → | 1 | `{"charger_id","requested_at"}`. Solo con `auto_request_on_plug`. Sin NTP se omite `requested_at`. |
| `server/auth/response` | ← | 1 | `{"charger_id","authorized","max_current_ma","quota_wh"}` o `{"authorized":false,"reason"}` |
| `server/commands/stop` | ← | 1 | `{"charger_id","reason"}` |
| `central/sessions/events` | → | 1 | `plugged`, `unplugged`, `started` (informativos) y `finished` con `total_energy_wh` y `reason`. Todos llevan `charger_id`; `session_id` va cuando aplica. |
| `central/telemetry/batch` | → | 0, cada 5 s | Binario LE: `count(u16)` + N×`[charger_id u16, current_ma u16, energy_wh_delta u16]` |
| `central/telemetry/detail` | → | 0, cada 5 s | Un JSON por cargador online (estado, tensiones, corriente, potencia, pf, energía, sesión, flags, modo, fw) |
| `central/inventory` | → | 1, retained | `{"central_fw_version","chargers":[{"charger_id","online","fw_version","state","mode","ip"}]}`. Se publica al cambiar algo y cada 60 s. |
| `server/ota/command` | ← | 1 | `{"ota_id","target":"central"|"charger","charger_id","version","url","sha256","size"}` |
| `central/ota/status` | → | 1 | `{"ota_id","target","charger_id"(null en central),"state","progress_pct","error_code","version"}` |

El `charger_id` del servidor es directamente el id LAN del cargador (1..4). Un `auth/response` o un `stop` con otro valor se ignora y queda en el log.

Reconexión: backoff exponencial de 1 s a 60 s, que vuelve a 1 s al conectar. El cliente MQTT corre en su propia tarea de FreeRTOS. El `connect` TCP/TLS es bloqueante, y en `loop()` frenaría el CMD a los cargadores, que cortan por watchdog a los 3 s.

## Ciclo de vida de una sesión

```
auth/response authorized=true ──► ACTIVE ──(charger reporta last_session_id == id)──► finished (energía y motivo del cargador)
                                    │
                                    ├─ commands/stop ─► STOPPING (authorize=0, misma session_id)
                                    │                     ├─ telemetría con last_session_id ─► finished (motivo del cargador)
                                    │                     └─ 10 s sin respuesta ─► finished (última energía, "user_stopped")
                                    ├─ EV nunca conectado en 10 min ─► finished (0 Wh, "auth_timeout")
                                    └─ cargador offline > SESSION_RESUME_WINDOW_MS (5 min) ─► finished (última energía, "charger_offline")
```

- **Inicio desde la PWA** ([`docs/50`](../../docs/50-algoritmo-reparto-carga.md)). Enchufar el cable solo publica `plugged`. El servidor manda un `auth/response` cuando el residente presiona "iniciar", y puede llegar antes de enchufar: se acepta igual. Con `auto_request_on_plug` (NVS, por defecto **apagado**), la transición A→B sin sesión publica un `auth/request` una vez por enchufada, con hasta 3 intentos cada 30 s mientras no haya respuesta.
- **Creación**: `session_id` es un u32 aleatorio distinto de 0. El CMD lleva `authorize=1`, `max_current_da` (lo que asigna el reparto), `session_id` y `quota_wh`, y sale cada 250 ms. Va por unicast a la última IP conocida del cargador, o por broadcast de subred si está offline.
- **Renovación**: un nuevo `authorized=true` para un cargador con sesión de servidor activa actualiza la corriente y la cuota **sin cambiar la `session_id`**, así no se reinicia la energía.
- **`started`** se publica la primera vez que el cargador reporta C dentro de la sesión.
- **Exactamente un `finished` por sesión**. Al cerrar, la `session_id` queda en `last_fin` (NVS) y la telemetría posterior con ese `last_session_id` se ignora. El evento pasa por un outbox persistente (8 entradas) y se borra al recibir el PUBACK. Tras una reconexión se reenvía lo que no se confirmó. No hay reenvío por tiempo dentro de una misma conexión (ver "Notas para el servidor").
- **Reinicio del maestro**: las sesiones activas y su última energía se persisten (al cambiar de estado, y la energía cada 5 min) y se retoman al arrancar con la misma `session_id`. Los cargadores las mantienen suspendidas durante `SESSION_RESUME_WINDOW_MS`.
- **Sin uplink**: no se crean sesiones nuevas (llegan por MQTT), pero las existentes siguen. La cuota la corta el propio cargador.
- **Stop del servidor sin sesión local** (p. ej. NVS perdida): se publica `finished` con 0 Wh y `reason:"no_session"`, para que el servidor no quede con una sesión abierta para siempre.

### Modo local / pruebas

Cuando hay servidor configurado, **no se puede iniciar una carga desde la web**: el servidor es quien valida el saldo. Para probar en banco, active "Modo local/pruebas" en la config del servidor. Las sesiones locales:
- se ven como `(local)` en el panel, con la corriente elegida (6–48 A) y sin cuota;
- **no publican `finished`**, para no liquidar por error una sesión real del mismo `charger_id`. Quedan solo en el historial del panel;
- bloquean los `auth/response` del servidor para ese cargador mientras están activas.

Sin servidor configurado, el control local está siempre habilitado. **Detener** una carga desde la web está siempre permitido.

## Reparto de carga

Se recalcula cada segundo y ante cualquier evento (sesión nueva o cerrada, config nueva).

```
budget = max_site_current_ma × safety_factor        (si nunca llegó config: 16 A por defecto)
         − corriente medida de cargadores en modo wallbox autónomo (no obedecen al maestro)
```

1. **Conjunto S**: sesiones activas en un cargador online que ya adoptó la `session_id`, y que están en **C**, o en **B** sin haber arrancado aún o pausadas por presupuesto.
2. **Admisión FIFO**: entran a S como máximo `N_max = budget / 6 A` sesiones, por orden de llegada. Las demás reciben `max_current_da = 0`, que es **pausa**: `authorize=1` con < 60 dA deja la sesión abierta sin entregar energía. El cargador sale de la pausa solo cuando el reparto le vuelve a asignar corriente.
3. **Admitidas**: si la suma pedida (`min(max_current_ma, 48 A)`) cabe en el presupuesto, cada una recibe lo que pidió. Si no, cada una recibe 6 A más el sobrante repartido en proporción a su margen (pedido − 6 A). Es un escalado proporcional con piso de 6 A, siempre truncando.
4. **Resto** (EV no enchufado, o EV que pasó a B por su cuenta): solo recibe sobrante (≥ 6 A), en orden FIFO. Así **la suma de todo lo ofrecido nunca supera el presupuesto**, aunque todos pasen a C a la vez.

`static_fallback_current_ma` se guarda pero no se usa todavía: según docs/50 aplica cuando calla la subestación, que este maestro aún no integra. Simplificación respecto de docs/50: no hay commit en dos fases (PREPARE/T_settle). Cada segundo se aplica el reparto completo, y los EV tienen hasta 5 s (IEC 61851-1) para obedecer una bajada.

## OTA

### Maestro (`target:"central"`)

1. **Rechazo `rejected_busy`**: si ya hay una descarga en curso, o si **alguna sesión se creó o pasó a C hace menos de 60 s**. Con sesiones más viejas, la actualización **se permite**: el reinicio dura unos pocos segundos, y los cargadores suspenden por watchdog y retoman la misma sesión dentro de los 5 min de `SESSION_RESUME_WINDOW_MS`.
2. **Descarga**: corre en una tarea aparte, para que el loop siga mandando CMD. Usa `HTTPClient` (http o https) y escribe en `Update` mientras calcula el SHA-256 (mbedtls). El tamaño y el hash se verifican **antes** de `Update.end(true)`; si no coinciden, se ejecuta `Update.abort()`. En https se usa `setInsecure()`: la integridad la garantiza el `sha256` que llega por el canal MQTT autenticado, no el TLS de la descarga. Durante la descarga se publica `downloading` cada 10 %.
3. **Reinicio**: el OTA pendiente se guarda en NVS y el maestro reinicia.
4. **Rollback**: el bootloader del core 3.3 trae `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y`. `verifyRollbackLater()` devuelve `true`, así que la imagen nueva arranca en `PENDING_VERIFY` y se confirma (`esp_ota_mark_app_valid_cancel_rollback`) **recién al conectar MQTT**. Si no lo logra en 120 s, se ejecuta `esp_ota_mark_app_invalid_rollback_and_reboot()`. Si reinicia sin confirmar, el bootloader también vuelve a la imagen anterior.
5. **Resultado**: tras el reinicio y ya conectado se publica `success` con la versión que corre, o `failed` con `error_code:-10` si arrancó la imagen anterior.

### Cargadores (`target:"charger"`)

`charger_id` 0 o ausente significa todos los cargadores online. Se envía un `OtaPayload` (`MsgType::OTA`) cada 1 s hasta recibir un `OtaStatus` con el mismo `ota_id`, con un máximo de 10 intentos (si no, `failed`/-21). Cada `OtaStatus` se traduce a `central/ota/status` cuando cambia de estado o avanza ≥ 10 %. El cargador descarga directo del servidor y él mismo rechaza (`rejected_busy`) si tiene una sesión.

### Códigos de error

Los positivos vienen de `Update.getError()`.

| Código | Significado |
|---|---|
| -1 | Comando inválido (url, sha256, size, target o charger_id) |
| -2 | Error de conexión HTTP |
| -3 | Estado HTTP ≠ 200 |
| -4 | `Content-Length` ≠ `size` |
| -5 | SHA-256 no coincide |
| -6 / -7 / -9 | Fallo en `Update.begin` / `write` / `end` |
| -8 | Corte o timeout del stream |
| -10 | Rollback (arrancó la imagen anterior) |
| -11 | Sin memoria / no se pudo crear la tarea |
| -12 | Ocupado |
| -14 | URL demasiado larga (maestro 511, cargador 255) |
| -21 | El cargador no respondió |
| -22 | No hay cargadores online |

## Seguridad

- **LAN**: solo tramas v2 con HMAC-SHA256 truncado (`lan_key`) y anti-replay `(boot_ctr, seq)` por cargador. `boot_ctr` se incrementa y persiste en cada arranque, antes de emitir la primera trama. El panel muestra por cargador los rechazos por HMAC y por replay.
- **Web**: todo (HTML, API y 404) pasa por HTTP Basic. Los cambios de estado solo se aceptan por POST con la cabecera `X-PintuEV`: un formulario de otro origen no puede ponerla sin preflight CORS, y el maestro no lo responde, así que se mitiga CSRF. Los textos que vienen de los cargadores se insertan con `textContent`. HTTP Basic viaja **en claro** por la LAN; no exponga el puerto 80 fuera de la red del sitio.
- **MQTT**: TLS con CA en NVS. "TLS inseguro" requiere activarlo a propósito y queda señalado en el log.

## Diferencias con MAESTROS31 y por qué

| MAESTROS31 | Este firmware | Motivo |
|---|---|---|
| Structs UDP duplicados a mano, sin autenticación | `pintuev_proto` v2: HMAC + anti-replay, fuente única | Cualquiera en el WiFi podía autorizar cargas o cambiar el PWM. WALLESCLAVO1 llegó a interpretar el PWM como amperios. |
| Tópicos `pintuev/maestro/...` propios | Contrato del servidor `sites/{site}/...` | La API (`mqtt-router.service.ts`) solo entiende ese contrato. |
| PubSubClient, connect bloqueante en `loop()` cada 5 s | espMqttClient en tarea propia, backoff 1 s → 60 s, LWT, QoS1, TLS | Un connect colgado dejaba a los cargadores sin CMD (watchdog). Hacían falta LWT y QoS1 para `status`, `auth` y `finished`. |
| `authorize` y `pwm` por cargador desde web o MQTT, sin sesiones | Sesiones con `session_id`, cuota, un `finished` por sesión y outbox persistente | La facturación necesita sesiones identificables, y las pausas C→B→C no deben reiniciar la energía. |
| Fin de sesión deducido de `sesionActiva` y solo en RAM | El cargador reporta `last_session_id`/`end_reason`; sesiones en NVS | Un reinicio del maestro perdía la sesión y su cobro. |
| Sin reparto de carga | Presupuesto del sitio, piso de 6 A, FIFO, pausa | Requisito de docs/50: no disparar la acometida. |
| CMD broadcast `255.255.255.255` cada 100 ms | Unicast a la última IP (broadcast de subred como respaldo) cada 250 ms | Menos tráfico; el intervalo es el del protocolo. |
| Web y `/api/setServer` abiertos, por GET, devuelven todo | Basic auth, POST con anti-CSRF, contraseña MQTT nunca expuesta | Cualquiera en la LAN podía redirigir el maestro a otro broker. |
| Control local siempre activo | Inicio local deshabilitado si hay servidor, salvo "modo local/pruebas" | El servidor es quien valida el saldo. |
| Sin OTA | OTA del maestro con SHA-256 y rollback, y reenvío OTA a los cargadores | Mantenimiento remoto. |
| AP de configuración abierto | AP protegido con la clave admin | Evitar que alguien reconfigure el WiFi. |

## Notas para el servidor y limitaciones conocidas

- **Liquidación con `session_id`**: el servidor liga el `session_id` de `started` a la sesión abierta y lo guarda al liquidar. Descarta un `finished` cuyo `session_id` ya se liquidó o que no coincide con el ligado, así que un reenvío tras reconexión no liquida la sesión siguiente del mismo cargador.
- El servidor ya consume `telemetry/detail`, `inventory` y `ota/status` (página "Firmware" del admin).
- Si un cargador pierde su NVS y su `boot_ctr` vuelve a valores bajos, el maestro descarta sus tramas por replay hasta reiniciarse (se ve en "rechazos replay").
- El cargador guarda en NVS la sesión abierta y su energía inicial, así que un reinicio normal la retoma. Solo si pierde la NVS la energía previa al reinicio no se factura.
- Un EV que se enchufa y nunca pide energía (queda en B sin haber arrancado) reserva su parte del presupuesto mientras la sesión siga activa.
