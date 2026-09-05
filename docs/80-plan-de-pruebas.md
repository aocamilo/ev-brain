# Plan de pruebas

## Niveles de prueba

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Dominio (`core/`, `proto/`) | `pytest`, en CPython en el Mac | Allocator, FSM de sesión, commit en dos fases, cuota de energía, empaquetado/desempaquetado de tramas, HMAC/anti-replay. Sin hardware. |
| Integración de protocolo | Simulador en host (fase 7) | El dominio completo reaccionando a una secuencia realista de mensajes, con reloj y red simulados. |
| Un nodo real | Central física + una ESP32 simuladora | JOIN, beacon, autorización, rebalanceo, telemetría, todo por el aire. |
| Carga (fase 8) | Central física + simulador de 60 cargadores virtuales | Estabilidad de memoria y de latencia con la escala objetivo. |

## Casos obligatorios en `core/` (TDD, fase 3)

- **`registry.py`**: alta de un cargador nuevo, alta hasta el límite de 60, rechazo del 61°, baja, lookup por `charger_id` inexistente.
- **`budget.py`**: presupuesto normal, degradación por silencio de la sub estación >60 s, recuperación al volver el reporte, tope por `limite_configurado_app` vs tope físico (el menor gana).
- **`allocator.py`**: reparto equitativo entre N sesiones dentro de `N_max`, clamp a `I_MIN`/`I_max`, redistribución de sobrante en 2-3 pasadas, cola FIFO cuando se excede `N_max`, atención de la cola al liberarse un cupo.
- **`session.py`**: cada transición válida de la FSM (ver [02-glosario-y-dominio.md](./02-glosario-y-dominio.md)), y que las transiciones inválidas se rechacen explícitamente.
- **`quota.py`**: consumo progresivo de cuota, agotamiento exacto en 0 (no negativo), renovación con uplink disponible.
- **`rebalance.py`** (el más crítico): éxito de las 4 fases, timeout de `SET_LIMIT_ACK` con reintentos agotados → rollback, corriente medida que no baja tras `T_settle` → rollback, y que el rollback deja el sistema exactamente en el estado previo (no un estado intermedio).

## Casos obligatorios en `proto/` (TDD, fase 4)

- Round-trip pack/unpack para cada tipo de mensaje.
- Rechazo de trama con HMAC inválido.
- Rechazo de trama con `seq` repetido o fuera de la ventana deslizante.
- Rechazo de trama que excede el payload máximo (231 B).

## Prueba de hardware, un nodo (fase 6-7)

Con la central física en `/dev/cu.usbserial-0001` y una segunda ESP32 corriendo el simulador de cargadores (fase 7), verificado por el REPL de `mpremote`:

1. El cargador simulado se une (`JOIN`→`JOIN_ACK`) tras escuchar el `BEACON`.
2. Simular `PLUG_EVENT` y una solicitud de autorización (con un stub de servidor que siempre autoriza, para no depender del backend real en esta fase).
3. Verificar `AUTH_GRANT` recibido con la corriente y cuota esperadas.
4. Simular una segunda solicitud que fuerce rebalanceo — verificar la secuencia `SET_LIMIT`→`SET_LIMIT_ACK`→espera→`AUTH_GRANT` al segundo.
5. Verificar telemetría agregándose correctamente.

## Prueba de failsafe

Apagar la central en caliente (desconectar alimentación) con un cargador simulado en sesión activa, y confirmar que este:
- Degrada a `I_MIN` a los 10 s sin heartbeat de la central.
- Corta la carga a los 30 s.

## Prueba de cambio de canal

Con la flota ya sincronizada, cambiar manualmente el canal del router WiFi del conjunto (o forzarlo en la central para la prueba) y confirmar que todos los nodos se re-sincronizan sin intervención en menos de ~15 s.

## Prueba de uplink

Con un broker Mosquitto local en Docker (ya disponible en el entorno de desarrollo):
- Verificar que el LWT se publica correctamente cuando la central se desconecta de forma anómala (simulado matando el proceso/cortando alimentación).
- Verificar que, sin uplink, las sesiones activas siguen gobernadas por su cuota local hasta agotarse, sin intervención del servidor.
- Verificar reconexión con backoff y recuperación de `config` retained tras un reinicio.

## Prueba de carga (fase 8, checkpoint de la decisión WROOM vs WROVER)

60 nodos simulados (simulador de flota corriendo en una o más ESP32, o en el host contra el protocolo real) durante **al menos 1 hora continua**, midiendo:

- Heap libre en la central a lo largo del tiempo (buscando fugas o fragmentación creciente).
- Latencia del ciclo de rebalanceo (PREPARE → COMMIT).
- Tasa de pérdida de tramas ESP-NOW.

Repetir con el firmware ya compilado como frozen bytecode (`manifest.py`). **Umbral de decisión**: si el heap libre no se sostiene por encima de ~25 KB durante la prueba, se migra a una ESP32-WROVER/S3 con PSRAM — sin reescribir `core/` ni `proto/`, solo recompilando y ajustando los adaptadores si es necesario.

## Hallazgos reales del simulador de flota (host)

El simulador de host (`firmware/simulator/host_simulator.py`) no es solo un ejercicio teórico: correrlo con 60 cargadores virtuales contra la `Central` real encontró tres bugs concretos antes de tocar hardware, documentados aquí porque ilustran por qué esta fase del plan es obligatoria y no un trámite:

1. **Enrutamiento por `charger_id` antes de que exista** — el primer intento del simulador entregaba el `JOIN_ACK` de vuelta al cargador virtual buscándolo por el `charger_id` que ese mismo mensaje le iba a asignar: nunca se entregaba. Se corrigió enrutando por MAC (conocida desde el arranque), igual que hace la central real internamente.
2. **`_pending_grants` se perdía en el rollback** — `_rollback_plan` borraba la entrada de la solicitud al reencolarla, así que `_advance_queue` nunca podía reintentarla: la sesión quedaba en `PENDING_AUTH` para siempre, sin `AUTH_GRANT` ni `AUTH_DENY`. Corregido en `app/orchestrator.py`.
3. **Redondeo hacia arriba en el allocator bajo alta concurrencia** — `core/allocator.py` usaba `round()` para los mA asignados; con suficientes cargadores compartiendo un reparto que no divide exacto, la suma total podía superar el presupuesto por unos pocos mA. La central rechazaba correctamente ese exceso (la salvaguarda de presupuesto funcionando como debía), pero cada reintento recalculaba el mismo exceso y nunca convergía: un atasco permanente a partir de cierto número de cargadores concurrentes. Corregido truncando (nunca redondeando hacia arriba) la corriente asignada — es la única dirección de error segura en un sistema que reparte corriente eléctrica.

Los tres quedan cubiertos por regresión en `firmware/central/tests/app/test_orchestrator.py` y `firmware/central/tests/integration/test_fleet_simulation.py`.

## Hallazgos reales de la prueba de carga en hardware

Correr la misma lógica en la ESP32 real (`firmware/central/hardware_load_test.py`, ver [ADR 0005](./adr/0005-frozen-bytecode-diferido.md)) encontró **tres bugs más** que el simulador de host no había atrapado — dos por ser específicos de MicroPython, uno por el patrón de admisión distinto (todas las solicitudes a la vez, en vez de escalonadas):

4. **`array(...) * int` no está soportado en MicroPython** — `core/registry.py` construía sus arrays binarios con `array("H", [0]) * MAX_CHARGERS`, válido en CPython pero no en MicroPython. Corregido construyendo la lista primero (`array("H", [0] * MAX_CHARGERS)`).
5. **`EspNowDownlink` nunca activaba la interfaz WLAN** — ESP-NOW exige la interfaz WiFi activa (aunque no conectada a un AP) o falla con `ESP_ERR_ESPNOW_IF`. Funcionaba por casualidad en `main.py` porque `connect_wifi()` ya la había activado antes; el adaptador no debía depender de eso implícitamente. Corregido llamando `wlan.active(True)` en el propio adaptador.
6. **El commit en dos fases sumaba telemetría no relacionada con el plan activo** — `RebalancePlan.evaluate()` volvía a sumar `Σ corriente_medida_actual` contra `budget_ma` antes de confirmar, usando un diccionario que acumulaba *cualquier* `TELEMETRY` recibida mientras el plan estuvo activo — incluida la de cargadores sin relación con esa negociación puntual. Con muchos cargadores activos reportando telemetría normal de fondo, esa suma quedaba muy por encima del presupuesto real y rechazaba admisiones válidas una y otra vez: con el patrón de solicitudes simultáneas de la prueba de hardware, la flota quedaba congelada en 31/60 para siempre. La corrección: el chequeo final ya no re-suma nada — el `allocator` (hallazgo 3) ya garantiza matemáticamente que la suma asignada no excede `budget_ma`; el commit solo necesita confirmar que los cargadores efectivamente reducidos obedecieron, que es justo lo que ya verificaba el paso anterior. Ver [`docs/50-algoritmo-reparto-carga.md`](./50-algoritmo-reparto-carga.md).

Corregidos los seis, la corrida completa de **2 horas de tiempo simulado** en hardware real terminó con los 60 cargadores admitidos y cargando, cola vacía, y heap estable en ~101 KB libres sin tendencia de caída — resultados en el ADR 0005.

## Hallazgos del primer arranque real contra WiFi + MQTT reales

La prueba de carga anterior corre `Central` en memoria, sin WiFi ni radio real. La primera vez que `main.py` arrancó de verdad — WiFi real, luego ESP-NOW real, luego MQTT real — aparecieron **dos bugs más**, ninguno cubierto por los tests anteriores porque ninguno tenía forma de ejercitarlos sin hardware real:

7. **`wlan.config(channel=...)` revienta con la interfaz STA ya conectada** — `main.py` llamaba `downlink.set_channel(channel)` para fijar el canal ESP-NOW al mismo canal de la conexión WiFi, pero forzar el canal de una interfaz STA ya asociada a un punto de acceso no es una operación válida: `RuntimeError: Wifi Unknown Error 0xffffffff`. ESP-NOW ya sigue automáticamente el canal de la conexión STA una vez asociada — la llamada era innecesaria además de destructiva. Corregido eliminándola de `main.py`; `channel` se sigue leyendo (para anunciarlo en el `BEACON`), solo se dejó de intentar fijarlo.
8. **El módulo `espnow` de MicroPython exige que hasta la MAC de broadcast esté registrada como peer** — a diferencia de la API cruda de ESP-NOW. Sin `espnow.add_peer(BROADCAST_MAC)` previo, el primer `broadcast()` (el propio `BEACON`, la primera línea de `beacon_task`) revienta con `OSError(ESP_ERR_ESPNOW_NOT_FOUND)` y tumba esa tarea asyncio. Como el límite real de ESP-IDF es 20 peers **en total**, este hallazgo obligó además a bajar el pool LRU de cargadores unicast de 20 a **19**, dejando el slot restante reservado de forma permanente para broadcast. Corregido en `adapters/espnow_downlink.py`.

Con ambos corregidos, la central arrancó, conectó WiFi real, y conectó al broker MQTT real como `test-site` — visible en los logs de Mosquitto y confirmado con `AUTH_GRANT`/`auth/response` reales de punta a punta. Ver `docs/72-conectar-central-al-broker.md` para el procedimiento completo y la evidencia.

## Hallazgos reales del firmware del cargador contra hardware real

Primera vez que `firmware/charger/main.py` corrió contra la Central real (ver `docs/42-cargador-verificacion-manual.md` para el procedimiento completo). Dos hallazgos, ninguno cubierto por la suite de pytest porque ninguno es detectable corriendo solo en CPython:

9. **`bytes.ljust()` no existe en este build de MicroPython** — `device_uid_from_chip()` usaba `machine.unique_id()[:6].ljust(6, b"\x00")` para garantizar 6 bytes exactos. CPython's `bytes` sí tiene `.ljust()`, así que los tests con los stubs de `stubs/machine.py` nunca lo detectaron — pero MicroPython 1.28 lo rechaza con `AttributeError: 'bytes' object has no attribute 'ljust'`, tumbando `main()` antes de arrancar ninguna tarea asyncio. Corregido con padding manual (`raw + b"\x00" * (6 - len(raw))`).
10. **El orquestador leía un atributo que solo existía en el doble de pruebas** — `heartbeat_tick`/`telemetry_tick` en `app/charger.py` leían `self._pilot.duty` para reportar la corriente ofrecida. `FakePilot` (el doble de test) expone `.duty` como conveniencia para las aserciones, pero ni `ports/pilot.py::PilotPort` ni el adaptador real `adapters/cp_pilot.py::CpPilot` lo declaran — no hay getter en el contrato del puerto, solo `set_duty()`. Los 61 tests con el fake pasaban sin problema, pero la primera vez que un `AUTH_GRANT` real llegó por ESP-NOW y disparó `telemetry_tick`, el cargador crasheó con `AttributeError: 'CpPilot' object has no attribute 'duty'`. Corregido haciendo que `ChargerApp` rastree su propio `_current_duty` en vez de leerlo de vuelta del puerto; se agregó `test_telemetry_tick_does_not_read_pilot_state_back` con un doble que solo implementa el contrato real de `PilotPort`, para que un doble de prueba con más superficie que el puerto real no vuelva a esconder este tipo de bug.

Con ambos corregidos, se confirmó el ciclo completo: descubrimiento de canal → `JOIN`/`JOIN_ACK` con `charger_id` coincidente en ambos extremos → autorización real disparada por `POST /me/charger/start` → `AUTH_GRANT` real recibido y procesado por ESP-NOW → operación estable (`seq` de 2 a 53 sin caídas, docenas de `HEARTBEAT`/`TELEMETRY`).

**Lección aparte, no un bug de firmware**: entre esta sesión y una verificación anterior, el Mac cambió de red (de la WiFi del conjunto a un hotspot y de vuelta). La Central seguía conectada a su WiFi de siempre, pero como el Mac ya no estaba en esa misma subred, no había forma de que se alcanzaran para MQTT — sin ningún síntoma más claro que "la Central nunca aparece en los logs de Mosquitto". Ver la nota en `docs/42-cargador-verificacion-manual.md` sobre mantener Mac y Central en la misma LAN.
