# Verificación manual del firmware del cargador (`firmware/charger/`)

Recorrido de punta a punta con las dos ESP32 físicas (Central + Cargador), mismo espíritu que [`docs/72-conectar-central-al-broker.md`](./72-conectar-central-al-broker.md) y [`docs/41-pwa-verificacion-manual.md`](./41-pwa-verificacion-manual.md).

**Estado de esta verificación**: el descubrimiento de canal, `JOIN`/`JOIN_ACK`, y una autorización de carga real disparada por REST y entregada como `AUTH_GRANT` real por ESP-NOW se confirmaron con las dos placas físicas (ver "Ya confirmado" abajo). Un intento de `SET_LIMIT` real (forzando un rebalanceo con dos autorizaciones simultáneas) se disparó pero no se pudo confirmar de punta a punta — la sesión terminó sola con un `STOP_ACK` inesperado antes de poder verificarlo, sin investigar la causa (ver "Intentado sin cerrar"). El circuito del Control Pilot se conectó a una fuente de 12V durante esta sesión, pero la lectura de GPIO34 no cambió (sigue leyendo como un pin flotante) — pendiente de revisión física del cableado antes de poder calibrar. Todo lo que depende de una señal J1772 real (`PLUG_EVENT`, cierre de relés) queda pendiente — ver "Pendiente de correr".

## Requisitos previos

- Todo lo de [`docs/72`](./72-conectar-central-al-broker.md): Docker Compose arriba, migraciones y seed corridos, ESP32 Central con WiFi configurado.
- `firmware/charger/config.json` con el **mismo** `site_key_hex`/`site_id_hash` que `firmware/central/config.json`.
- **El Mac y la Central deben estar en la misma red LAN.** Si el Mac cambia de red (hotspot, otra WiFi) después de que la Central ya arrancó, la Central sigue conectada a su red vieja y no puede alcanzar el broker en la IP nueva del Mac — hay que actualizar `mqtt_host` en `config.json` de la Central y resetearla. Esto pasó de verdad en esta sesión (el Mac saltó de `192.168.40.13` a un hotspot en `172.20.10.4` entre una verificación anterior y esta).
- `mpremote reset <puerto>` después de cualquier `fs cat`/`exec` sobre cualquiera de las dos placas — entrar al REPL crudo interrumpe el `asyncio.run(main())` en curso (ver nota en `firmware/charger/README.md`).

```bash
pnpm compose:up
pnpm db:migrate && pnpm db:seed
AUTH_DEV_HEADER=true pnpm dev     # API en :3000
```

## Ya confirmado (esta sesión, con las dos ESP32 físicas)

### 1. Identificación de hardware

Dos ESP32 conectadas: `/dev/cu.usbserial-0001` (Central, ya corriendo MicroPython) y `/dev/cu.usbserial-3` (Cargador). Esta última corría el sketch Arduino original (`ESP32-D0WD-V3 rev 3.1`, firmware Arduino confirmado por volcado de flash — partición NVS completamente virgen, prueba de que nunca había usado WiFi/ESP-NOW). El sketch fuente se recuperó y se preservó en `firmware/charger/legacy/` antes de reflashear.

### 2. Flasheo y despliegue

```bash
esptool --port /dev/cu.usbserial-3 erase-flash
esptool --port /dev/cu.usbserial-3 --baud 460800 write-flash 0x1000 <ESP32_GENERIC-...-v1.28.0.bin>
cd firmware/charger && make deploy PORT=/dev/cu.usbserial-3
mpremote connect /dev/cu.usbserial-3 fs cp config.json :config.json
```

### 3. Spike de muestreo del ADC (parcial, dos intentos)

Con el CP sin conectar (pin flotante), la ventana de 2.5 ms capturó 23-29 muestras por lectura (contra 150 en el sketch Arduino) — dentro de lo esperado, en el extremo bajo. La lectura reconstruida fue estable y consistente (~1.17V, plana en 5 corridas), consistente con un pin flotante, no con ruido de muestreo.

Más tarde en la misma sesión, con la fuente de 12V del circuito CP ya conectada, se repitió la medición esperando ver un cambio (algo cercano al estado A original, ~10.5V). La lectura salió **exactamente igual**: 142000 µV planos, idénticos bit a bit a la corrida anterior con el pin flotante. Eso sugiere que la señal del divisor todavía no llega físicamente a GPIO34 — candidatos: GND no compartido entre la fuente del circuito CP y la ESP32, o continuidad rota entre el punto medio del divisor y el pin. **Sigue sin confirmarse la calibración contra una señal J1772 real** — pendiente de revisión física del cableado antes de repetir.

### 4. `JOIN`/`JOIN_ACK` real por ESP-NOW

Tras resetear la Central para reconectarla a la red correcta del Mac (ver "Requisitos previos"), el cargador completó su barrido de canales y el handshake completo:

```
# Cargador, /state.json tras el JOIN:
{"seq": 2, "charger_id": 2}

# Central, /state.json:
{"device_uid_to_charger_id": {"1cc3abc381f4": 2}, "next_charger_id": 3}
```

`1cc3abc381f4` es la MAC del cargador sin separadores — confirma que `device_uid` se derivó correctamente de `machine.unique_id()`. `charger_id=2` coincide exactamente con el cargador sembrado (`apps/api/prisma/seed.ts`), verificado en ambos extremos.

### 5. Autorización de carga real (REST → API → MQTT → Central → ESP-NOW)

```bash
curl -s -i -XPOST http://localhost:3000/me/charger/start -H "x-user-id: 00000000-0000-0000-0000-0000000000a1"
# {"authorized":true,"maxCurrentMa":16000,"quotaWh":50555}
```

Con un `print()` de diagnóstico temporal en `handle_frame` (retirado después de confirmar), se capturó el `AUTH_GRANT` real llegando por el aire:

```
DEBUG frame.type= 7 handler= _handle_auth_grant
```

### 6. Bug real encontrado y corregido

La primera vez que llegó un `AUTH_GRANT` real, el cargador crasheó:

```
AttributeError: 'CpPilot' object has no attribute 'duty'
  File "app/charger.py", line 248, in telemetry_tick
```

`heartbeat_tick`/`telemetry_tick` leían `self._pilot.duty` — un atributo que solo existía en el doble de pruebas (`FakePilot`), no en `PilotPort` ni en el adaptador real `CpPilot`. Se corrigió haciendo que `ChargerApp` rastree su propio `_current_duty` en vez de leerlo de vuelta del puerto, y se agregó un test de regresión (`test_telemetry_tick_does_not_read_pilot_state_back`) con un doble que solo implementa el contrato real de `PilotPort`, para que este tipo de gap no vuelva a pasar los tests sin fallar en hardware.

Tras el fix, redesplegado y verificado: el cargador corrió sin caerse durante ~30 s después de una nueva autorización, enviando `AUTH_GRANT`, más de una docena de `HEARTBEAT` (cada 2 s) y varias `TELEMETRY` (cada 5 s) — `seq` subió de 2 a 53 sin ningún traceback.

### 7. Intento de `SET_LIMIT` real (sin cerrar)

Para probar `SET_LIMIT` sin un segundo cargador físico, se forzó contención de presupuesto: se habilitó temporalmente el cargador 3 sembrado (fixture normalmente `disabled`, sin saldo) y se bajó `maxSiteCurrentMa` a 20000 vía `PATCH /admin/site`, de forma que autorizar los dos cargadores (16000 mA cada uno) excediera el presupuesto y forzara reducir al cargador real. Ambas autorizaciones (`POST /me/charger/start`) devolvieron `authorized:true`, y el rebalanceo se disparó — pero la sesión del cargador real terminó sola, `endReason: "unknown"` (el valor por defecto del backend cuando `sessions/events` reporta `"finished"` sin razón explícita, es decir: sí llegó un `STOP_ACK` real), unos 15 s después de la segunda autorización, sin que se llegara a confirmar si el `SET_LIMIT` se había aplicado antes de eso.

No se investigó la causa a fondo. Candidato más probable: las dos autorizaciones se dispararon con solo 3 s de diferencia, pero el propio commit del primer cargador (sin nada que reducir) tarda igual los 6 s completos de `SETTLE_MS` — el segundo rebalanceo pudo arrancar mientras el primero seguía activo, encolando y solapando de una forma no ejercitada por los tests con fakes. Repetir esta prueba con más espaciado (dejar que la primera autorización asiente del todo, ~7-8 s, antes de la segunda) y sin reiniciar el cargador de por medio, para tener visibilidad continua. Los fixtures modificados (estado del cargador 3, saldo del usuario de saldo bajo, `maxSiteCurrentMa`) se revirtieron a sus valores de seed al terminar.

## Pendiente de correr (requiere el circuito CP físico conectado y alimentado)

### 1. Calibración del Control Pilot contra una señal real

Con la fuente de 12V del circuito ya conectada la lectura de GPIO34 no cambió (ver punto 3 arriba) — antes de repetir el spike hace falta revisar físicamente que el punto medio del divisor 10k/3.3k llegue de verdad al pin, y que la fuente del circuito CP comparta GND con la ESP32. Con la señal llegando, comparar contra un voltímetro o contra lo que reportaba el sketch Arduino original en el mismo estado físico. Si el muestreo más delgado de MicroPython (23-29 muestras vs. 150) resulta ruidoso en la práctica, ver la nota de mitigación en `docs/12-firmware-cargador.md`.

### 2. `PLUG_EVENT` real y cierre de relés

Con un vehículo real o un simulador de CP conectado: verificar que A→B dispara `PLUG_EVENT`, que tras `AUTH_GRANT` el duty cambia de 1023 (suspensión) al valor correspondiente a la corriente otorgada, y que B→C (el vehículo empieza a "pedir" corriente) cierra los relés (verificable con un multímetro en continuidad, o con el propio consumo si hay una carga resistiva de prueba).

### 3. `SET_LIMIT` real en un rebalanceo, confirmado de punta a punta

Repetir el intento del punto 7 de "Ya confirmado" con más espaciado entre autorizaciones, o con un segundo cargador físico real (una tercera placa, o `firmware/simulator/esp32_fleet_firmware.py` una vez corregido su bug de `src_id`/`dst_id` intercambiados), y confirmar `SET_LIMIT`→`SET_LIMIT_ACK`→telemetría inmediata sin que la sesión termine inesperadamente.

### 4. Corte remoto desde el panel admin y la PWA

Con una sesión de carga activa, usar el botón "Cortar" en `/admin` (ver `docs/41-pwa-verificacion-manual.md`) y confirmar `STOP`→`STOP_ACK` real, relés abiertos, PWM en suspensión.

### 5. Failsafe con la Central apagada

Con una carga activa, apagar la Central (o desconectar su alimentación) y confirmar que el cargador degrada a `I_MIN` a los 10 s y corta a los 30 s de forma autónoma, sin ningún mensaje de la Central — ver la tabla de failsafe en `docs/12-firmware-cargador.md`.
