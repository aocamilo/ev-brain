# Firmware de la ESP32 Cargador

## Estado

Implementado en MicroPython (`firmware/charger/`), migrado desde el sketch Arduino original que corría en esta misma placa (preservado en [`firmware/charger/legacy/`](../firmware/charger/legacy/)). Verificado en hardware real contra la ESP32 Central física: descubrimiento de canal, `JOIN`/`JOIN_ACK`, y una autorización de carga real (`AUTH_GRANT`) recibida y aplicada. Pendiente de verificar: la calibración del Control Pilot contra una señal J1772 real (el circuito CP se conectó a una fuente de 12V, pero GPIO34 sigue leyendo un valor idéntico al de un pin flotante — pendiente de revisión física del cableado, ver `docs/42-cargador-verificacion-manual.md`) y el ciclo completo con un vehículo o simulador conectado (`PLUG_EVENT` → cierre de relés → `SET_LIMIT` en rebalanceo → `STOP_ACK`). Sensor de corriente/energía definido: **PZEM-004T v3.0** (ver "Telemetría" más abajo), integración pendiente. Ver [`docs/80-plan-de-pruebas.md`](./80-plan-de-pruebas.md) para el detalle de qué se ha corrido y qué no.

## De dónde viene este firmware

La ESP32 del cargador ya traía un sketch Arduino funcional y calibrado en hardware real: lee el Control Pilot por ADC, genera el PWM de control, y cierra dos relés de potencia. Ese sketch (`legacy/cargador-basico.ino`) es la fuente de la calibración electrónica (divisor resistivo, umbrales de voltaje, muestreo de pico) que este firmware reutiliza tal cual — ver "Lectura del Control Pilot" más abajo. Lo que el sketch original **no tenía** era ninguna comunicación: la partición NVS de la placa estaba completamente virgen antes de esta migración, prueba de que nunca había inicializado WiFi/ESP-NOW/Bluetooth. Cerraba los relés por su cuenta cuando detectaba un vehículo, sin esperar autorización de nadie.

Este firmware migra esa base a MicroPython y le agrega todo el protocolo (`docs/10-protocolo-espnow.md`) que lo conecta con la Central real: descubrimiento de canal, identidad, autorización remota antes de cerrar relés, corriente variable en vez de fija, y failsafe autónomo.

## Hardware y pines

Heredados sin cambios del sketch Arduino original, verificados en la placa física:

| Función | GPIO | Detalle |
|---|---|---|
| Lectura del Control Pilot | 34 | ADC1_CH6, entrada pura. ADC1 (no ADC2) es justo lo que hace viable esta migración: ADC2 queda inutilizable cuando ESP-NOW/WiFi está activo. |
| PWM del Control Pilot | 18 | LEDC, 1 kHz, resolución de 10 bits (0-1023). |
| Relé línea 1 | 22 | Lógica inversa: `HIGH` = abierto. |
| Relé línea 2 | 23 | Lógica inversa: `HIGH` = abierto. |

## Estructura (`firmware/charger/`)

Misma disciplina de puertos/adaptadores que la Central (`firmware/central/`):

```
core/        cp_state.py (clasificador CP con histéresis)  duty.py (mA <-> duty)
             failsafe.py (10s/30s)  session.py (máquina de estados operativa)
ports/       pilot.py  radio.py  storage.py  clock.py
adapters/    cp_pilot.py (ADC/PWM/relés reales)  espnow_radio.py  file_storage.py  rtc_clock.py
app/         charger.py -- orquestador, cablea todo lo anterior
tests/       pytest -- corre en el Mac, sin flashear nada
stubs/       machine/network/espnow/micropython mínimos para poder importar adapters/ en CPython
main.py      bootstrap real, corre en el ESP32
legacy/      sketch Arduino original + volcado de la flash, preservados como referencia
```

`proto/` (framing, HMAC, anti-replay) vive en [`firmware/common/proto/`](../firmware/common/proto/), **compartido con la Central** — es la fuente única del formato de trama en ambos extremos.

## Lectura del Control Pilot

Muestreo de pico durante 2.5 ms (2.5 ciclos del PWM de 1 kHz que genera el vehículo), tomando el percentil 80%-93% de las muestras ordenadas — la meseta alta de la onda, no el promedio (que incluiría los flancos de bajada). Reconstrucción: `v_pin × 4.0303 + 0.6V` (divisor 10k/3.3k + caída de diodo). Umbrales de estado, idénticos al sketch original:

| Transición | Umbral |
|---|---|
| A → B | < 9.8 V |
| B → A | > 10.0 V |
| B → C | < 7.5 V, sostenido 1 s |
| C → B | > 7.8 V, sostenido 1 s |
| → ERROR | < 3.0 V |
| ERROR → A | > 3.5 V |

A↔B es inmediato (conexión/desconexión física, sin ambigüedad que debounciar). B↔C exige 1 s de estabilización porque la transición depende de una decisión del vehículo, no de un evento físico instantáneo, y un ruido momentáneo en la lectura no debe disparar el cierre de relés.

**Diferencia real medida en MicroPython vs. Arduino**: la ventana de 2.5 ms captura 23-29 muestras en MicroPython (medido en hardware real), frente a las 150 del sketch en C — el percentil 80%-93% queda con solo 3-4 muestras en vez de ~20. Mecánicamente el muestreo funciona (sin errores, sin crashes), pero **no se ha podido confirmar que la reconstrucción del voltaje sea correcta contra una señal J1772 real** todavía.

Se intentó dos veces: primero con el circuito CP sin conectar (lectura de un pin flotante, ~1.17V reconstruido, clasificado como `ERROR` — comportamiento correcto para esa entrada, pero no una prueba de calibración), y después con la fuente de 12V del circuito ya conectada — la lectura salió **exactamente la misma** (142000 µV planos, idéntica bit a bit a la del pin flotante), lo que sugiere que la señal del divisor todavía no está llegando físicamente al pin (posible falta de GND compartido entre la fuente del circuito CP y la ESP32, o continuidad rota entre el punto medio del divisor y GPIO34). Pendiente de revisión física del cableado antes de repetir la medición — ver `docs/42-cargador-verificacion-manual.md`. Cuando el circuito real esté disponible, si el muestreo más delgado resulta demasiado ruidoso en la práctica, la salida es ampliar la ventana de muestreo (a costa de una lectura menos frecuente) antes de considerar mover esta lectura a un módulo nativo en C.

## Corriente y duty cycle

`corriente_max_A = duty_% × 0.6`, válido para duty 10%-85% (`core/duty.py::ma_to_duty`). Por debajo de 6 A (10% duty, `I_MIN_MA`) el firmware **nunca** traduce a un duty proporcionalmente menor — suspende (duty 1023, +12V continuos, el mismo valor que usaba el sketch original para "sin corriente ofrecida"). Por encima de 85% se clampa, nunca se pide un duty inválido.

## Protocolo ESP-NOW: qué implementa

Todo el contrato de [`docs/10-protocolo-espnow.md`](./10-protocolo-espnow.md) del lado del cargador:

- **Descubrimiento de canal**: barre canales 1-13, 2.2 s por canal (margen sobre los 2 s de cadencia del `BEACON` de la Central), hasta encontrar uno con HMAC válido y el `site_id_hash` esperado.
- **`JOIN`/`JOIN_ACK`**: envía `device_uid` (6 bytes derivados de `machine.unique_id()`), la Central asigna `charger_id` y lo persiste — reconexiones futuras reutilizan el mismo id.
- **`PLUG_EVENT`**: al detectar A↔B, y también de forma proactiva al desconectar durante una carga activa (ver failsafe).
- **`AUTH_REQUEST`/`AUTH_GRANT`/`AUTH_DENY`**: el cargador manda `AUTH_REQUEST` al conectarse, pero **también acepta `AUTH_GRANT` sin haberlo mandado** — la Central real permite autorizar vía REST (`POST /me/charger/start`) sin exigir el roundtrip ESP-NOW previo (`firmware/central/app/orchestrator.py:284-290`), y esto se verificó en hardware real.
- **`SET_LIMIT`/`SET_LIMIT_ACK`**: aplica el nuevo duty y responde de inmediato con la corriente realmente aplicada, y manda una `TELEMETRY` extra sin esperar el próximo tick periódico — la Central verifica el asentamiento del rebalanceo contra la telemetría más reciente dentro de una ventana de 6 s.
- **`STOP`/`STOP_ACK`**: corte remoto o local. Un corte **iniciado localmente** (cable desconectado a media carga) manda `STOP_ACK` de forma proactiva sin esperar `STOP` de la Central — el protocolo lo permite (la Central no exige que `STOP` haya salido primero).
- **`HEARTBEAT`**: cada 2 s mientras hay algo conectado o en curso.
- **`ALARM`**: al entrar en estado `ERROR` del CP (corto a tierra o lectura inválida).

## Failsafe local (no negociable)

| Condición | Acción autónoma |
|---|---|
| Sin mensaje de la Central por 10 s | Degrada a `I_MIN` (6 A) si está cargando; también dispara un nuevo barrido de canales (coincide deliberadamente con "5 beacons perdidos" a 2 s de cadencia). |
| Sin mensaje de la Central por 30 s | Corta: abre relés, PWM a suspensión, sin esperar orden. |
| Vehículo pasa a estado A (cable desconectado) | Corte inmediato, sin esperar a la Central, reporta `PLUG_EVENT` y `STOP_ACK` si había una carga activa. |
| CP en estado `ERROR` (corto a tierra) | Abre relés, PWM a suspensión, reporta `ALARM` una vez. |

## Identidad y persistencia

`device_uid` (6 bytes del chip), `charger_id` asignado por la Central, y el contador `seq` de anti-replay se persisten en `/state.json` (mismo patrón que la Central, filesystem interno en vez de la partición NVS de ESP-IDF). Sobreviven reinicios.

## Telemetría sin sensor de corriente/energía (decisión explícita)

No hay sensor de corriente instalado todavía, aunque ya se definió cuál: **PZEM-004T v3.0** (mide V/I/P/energía por UART, con la energía acumulada ya calculada por el propio módulo, precisión de fábrica adecuada para facturación). Su integración es trabajo pendiente, no cubierto por este firmware — mientras tanto, `TELEMETRY.current_ma` reporta la **corriente ofrecida** (derivada del duty cycle realmente aplicado, nunca medida), y `energy_wh_delta` siempre es `0` — deliberadamente no se estima con `I × t × V` como hace el simulador de flota, porque eso produciría cifras de facturación a partir de un número inventado presentado como medición real.

Consecuencias, para que no se descubran después:

- El commit en dos fases del rebalanceo (`firmware/central/core/rebalance.py`) verifica el asentamiento comparando telemetría contra el límite nuevo. Con corriente ofrecida siempre "asienta" — la verificación queda degradada a confiar en el `SET_LIMIT_ACK`, sin detectar un cargador que acepta el ACK pero no obedece de verdad.
- La cuota de energía nunca se consume — ninguna sesión termina por cuota agotada, solo por `STOP` remoto o desconexión.
- `STOP_ACK.total_energy_wh` siempre es `0` — no hay facturación real por kWh todavía.

Integrar el PZEM-004T real (con la sesión de facturación consecuente) es el pendiente inmediato siguiente a este firmware.

## Pendientes que cierra este documento (heredados del contrato original)

1. **Sensor de corriente/energía**: tipo definido (PZEM-004T v3.0), integración pendiente; ver la sección anterior.
2. **Descubrimiento de canal ESP-NOW**: sí, implementado (barrido 1-13, ver arriba) — el sketch Arduino original no lo tenía porque no tenía ninguna radio activa.
3. **Mecanismo físico del contactor**: dos relés de 2 canales, GPIO 22/23, lógica inversa. El tiempo de respuesta real de los relés no se ha medido todavía (pendiente cuando el circuito de potencia esté conectado).

## Verificado en hardware real vs. pendiente

**Verificado** (con las dos ESP32 físicas, la Central real y el stack completo — Postgres, Mosquitto, API): barrido de canales y descubrimiento del `BEACON` real; `JOIN`/`JOIN_ACK` con asignación de `charger_id` coincidente en ambos extremos; una autorización de carga real disparada por `POST /me/charger/start` que llegó como `AUTH_GRANT` real por el aire y se procesó; operación estable durante varios minutos con decenas de `HEARTBEAT`/`TELEMETRY` sin caídas.

**Intentado sin cerrar** (necesita revisión física antes de repetir): un `SET_LIMIT` real disparado forzando contención de presupuesto entre dos autorizaciones simultáneas — el rebalanceo se disparó, pero la sesión del cargador real terminó sola con `endReason: "unknown"` (indica que llegó un `STOP_ACK` real inesperado) unos 15 s después de la segunda autorización, antes de poder confirmar si el `SET_LIMIT` se había aplicado. No se investigó a fondo la causa — candidatos sin descartar: solape entre dos rebalanceos consecutivos (el primero, de un solo cargador, tarda igual los 6 s de `SETTLE_MS` en comprometerse aunque no haya nada que reducir), o alguna interacción con los múltiples reinicios de la placa durante la misma sesión de pruebas. Repetir con más espaciado entre autorizaciones y sin reiniciar el cargador de por medio.

**Pendiente** (requiere el circuito CP físico conectado y alimentado — la fuente de 12V ya está conectada pero GPIO34 sigue leyendo un pin efectivamente flotante, pendiente de revisión de cableado — y opcionalmente un vehículo o el simulador de una segunda placa): calibración del muestreo de pico contra una señal J1772 real; `PLUG_EVENT` real seguido de cierre de relés; `SET_LIMIT` real confirmado de punta a punta; corte remoto desde el panel admin y desde la PWA en un navegador real. Ver [`docs/42-cargador-verificacion-manual.md`](./42-cargador-verificacion-manual.md) para el recorrido completo.
