# Algoritmo de reparto de carga

Este es el corazón del sistema: cómo se decide cuánta corriente recibe cada cargador activo, cómo se ajusta cuando cambian las condiciones, y cómo se hace sin arriesgar la instalación eléctrica del conjunto.

## Flujo de inicio de sesión (decisión de UX)

El usuario **inicia la sesión desde la PWA**, no automáticamente al conectar el cable. Conectar el cable solo genera un `PLUG_EVENT` que pone al cargador en estado `PLUGGED` (ver FSM en [02-glosario-y-dominio.md](./02-glosario-y-dominio.md)) — el residente ve en la PWA que su cargador está listo y presiona "iniciar carga". Esto da control explícito y evita cobros por conexiones accidentales.

```mermaid
sequenceDiagram
    participant V as Vehículo
    participant Ch as Cargador
    participant Ctr as Central
    participant Srv as Servidor
    participant App as PWA

    V->>Ch: Conecta cable (CP: A→B)
    Ch->>Ctr: PLUG_EVENT
    Ctr->>Srv: (vía MQTT, evento informativo)
    App->>Srv: Usuario presiona "iniciar carga"
    Srv->>Ctr: sites/.../server/auth/response {authorized, max_current_ma, quota_wh}
    Ctr->>Ch: AUTH_GRANT (ESP-NOW)
    Ch->>V: Aplica duty cycle → vehículo empieza a cargar (CP: B→C)
    Ch->>Ctr: HEARTBEAT / TELEMETRY periódicos
```

## Presupuesto disponible

Recalculado en cada ciclo de `rebalance_task`:

```
budget_ma = min(
    limite_configurado_app,                                   # tope administrativo
    capacidad_acometida_ma × factor_seguridad − consumo_no_EV_ma  # tope físico real
)
```

- `consumo_no_EV_ma` viene de `SUBSTATION_REPORT` (ver [13-firmware-subestacion.md](./13-firmware-subestacion.md)), restando lo que ya consumen los cargadores medido por ellos mismos.
- **Maestro Arduino con medidor de acometida** (PZEM por línea, `firmware/pintuev-arduino/src/master/grid.cpp`): como no se sabe en qué fases está cada cargador, se asume lo peor (cada amperio EV extra cae en la línea más cargada):
  `budget = min(max_site × factor, I_EV_actual + min_línea(site_capacity × factor − I_línea))`.
  Bajar es inmediato; subir, máximo 2 A/s. Sin lectura de alguna línea por 10 s → `static_fallback_current_ma`.
- Si la sub estación calla más de 60 s, `budget_ma` cae a `static_fallback_current_ma` (configurado por el administrador, conservador por diseño).
- `factor_seguridad` (ej. 0.9) deja margen sobre el límite físico del breaker/transformador.

## Allocator: equal-share con mínimo garantizado

```
I_MIN = 6000 mA   # 6 A, mínimo operable por IEC 61851-1

N_max = floor(budget_ma / I_MIN)

si n_sesiones_activas ≤ N_max:
    share_ma = budget_ma / n_sesiones_activas
    para cada sesión: asignado = clamp(share_ma, I_MIN, I_max_del_cargador)
    # redistribución de sobrante (2-3 pasadas):
    # el margen que dejan libre los cargadores que topan su I_max
    # se reparte de nuevo entre los que no llegaron a su tope
    repetir 2-3 veces:
        sobrante = Σ(share_ma − asignado_i) para los que toparon su máximo
        redistribuir sobrante entre los que no toparon, proporcional a su déficit

si no (n_sesiones_activas > N_max):
    los primeros N_max (por orden de llegada) reciben I_MIN
    el resto entra a una cola FIFO, esperando que se libere un cupo
```

La cola FIFO respeta el orden de solicitud — no hay priorización por usuario en el MVP (posible extensión futura, ej. prioridad por plan pagado).

## Commit en dos fases (rebalanceo seguro)

Este es el mecanismo de seguridad más importante del sistema: **nunca se autoriza corriente nueva contra un presupuesto que aún no se ha liberado de verdad**. Reducir el límite a un cargador no significa que el vehículo obedezca instantáneamente — IEC 61851-1 le da hasta 5 s para ajustar su consumo. Autorizar a un cargador nuevo antes de confirmar que los demás realmente bajaron podría exceder la capacidad física de la acometida.

```mermaid
sequenceDiagram
    participant Ctr as Central (rebalance_task)
    participant Old as Cargadores activos
    participant New as Cargador solicitante

    Note over Ctr: PREPARE
    Ctr->>Old: SET_LIMIT (reducido)
    Old-->>Ctr: SET_LIMIT_ACK (hasta 3 reintentos, timeout 1s)
    Note over Ctr: ESPERA (T_settle = 6s)
    Old-->>Ctr: TELEMETRY (verificar que la corriente medida bajó)
    alt corriente confirmada bajo presupuesto
        Note over Ctr: COMMIT
        Ctr->>New: AUTH_GRANT
    else timeout, ACK faltante, o corriente no bajó
        Note over Ctr: ROLLBACK
        Ctr->>Old: SET_LIMIT (restaura límites previos)
        Note over Ctr: El solicitante vuelve a la cola FIFO
    end
```

**Fases explícitas** (implementadas en `core/rebalance.py`, con reloj inyectado para poder testear timeouts sin esperar en tiempo real):

1. **PREPARE** — se calcula el nuevo reparto con el candidato incluido usando el allocator (`core/allocator.py`), que **garantiza matemáticamente** (por truncamiento, nunca redondeo hacia arriba, ver más abajo) que la suma de todo lo asignado no excede `budget_ma`; se envía `SET_LIMIT` reducido a todos los cargadores activos que deban ceder corriente.
2. **ESPERA** — se espera `SET_LIMIT_ACK` de cada uno (timeout 1 s, 3 reintentos) y adicionalmente `T_settle = 6 s` (5 s de margen IEC 61851-1 + 1 s de colchón) verificando por `TELEMETRY` que la corriente **medida** de esos cargadores reducidos bajó al nuevo límite, no solo que confirmaron el comando.
3. **COMMIT** — si todos los cargadores reducidos confirmaron por telemetría que bajaron a su nuevo límite, se envía `AUTH_GRANT` al cargador solicitante con su corriente y cuota. No se vuelve a sumar el presupuesto aquí: esa aritmética ya la garantizó el allocator en el paso 1 — recalcularla a partir de telemetría acumulada ad-hoc es además incorrecto, porque mezclaría lecturas de cargadores sin relación con esta negociación puntual (encontrado en hardware real, ver `docs/80-plan-de-pruebas.md`).
4. **ROLLBACK** — si cualquier paso falla (ACK faltante tras reintentos, timeout de asentamiento, o algún cargador reducido no bajó lo suficiente), se restauran los límites previos de los cargadores afectados y el solicitante permanece en la cola FIFO para el siguiente ciclo.

El mismo mecanismo se dispara no solo al recibir una solicitud nueva, sino también cuando:
- Se libera un cupo (un cargador termina su sesión) → se re-reparte el sobrante entre los activos y se atiende a la cola.
- Cambia el `budget_ma` (nuevo reporte de la sub estación, o cambio de config desde la app) → se re-ejecuta el reparto completo.

## Cuota de energía (independencia del uplink)

El descuento de saldo en tiempo real por kWh tiene un problema: **si se cae el uplink a mitad de una carga, el servidor no puede seguir descontando**, y no queremos ni cortar la carga agresivamente ni arriesgar saldo negativo.

Solución: cada `AUTH_GRANT` (originado en `sites/.../server/auth/response`) incluye una **cuota de energía en Wh** (`quota_wh`), calculada por el servidor a partir del saldo disponible del usuario y la tarifa del conjunto:

```
quota_wh = saldo_disponible / tarifa_por_kwh × 1000
```

- Mientras hay uplink, el servidor puede **renovar** la cuota periódicamente (extendiéndola si el usuario sigue con saldo).
- Si el uplink se cae, la central **no puede renovar la cuota**, pero la sesión sigue operando con la cuota ya otorgada.
- La central lleva la cuenta de `energy_wh_delta` reportado por `TELEMETRY` restándolo de la cuota restante (`core/quota.py`). Al llegar a 0, envía `STOP` localmente, sin necesitar al servidor.
- Cuando el uplink se restablece, la central reporta el consumo real acumulado (`sessions/events`, evento `finished` o `quota_exhausted`) y el servidor liquida el saldo exacto.

Esto garantiza: **nunca saldo negativo**, y **la carga nunca depende de que Internet esté vivo segundo a segundo**.

## Casos límite cubiertos por el diseño

| Caso | Comportamiento |
|---|---|
| Más solicitudes que `N_max` | Cola FIFO, se atienden en cuanto se libera cupo. |
| Sub estación deja de reportar | Presupuesto cae a `static_fallback_current_ma`. |
| Un cargador no confirma `SET_LIMIT_ACK` | Reintento ×3, luego se marca degradado, se reserva su corriente actual (no se le exige bajar más) y no se comete el commit hasta resolverlo o hacer rollback. |
| Corriente medida no baja tras `T_settle` | Rollback: no se autoriza al nuevo, el vehículo lento se queda como estaba. |
| Cuota agotada sin uplink | La central corta localmente (`STOP`), sin depender del servidor. |
| Uplink caído al momento de una nueva solicitud | No se autoriza (no hay forma de validar saldo); el cargador queda `PENDING_AUTH` hasta que vuelva el uplink. |
