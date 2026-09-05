# Firmware de la ESP32 Sub Estación (contrato)

> Hardware aún en diseño. Este documento fija el contrato de mensaje que la central espera, para que el diseño del hardware pueda avanzar en paralelo sin bloquear el firmware de la central.

## Responsabilidades

1. Medir el **consumo eléctrico total del conjunto** (no solo los EV) — típicamente en el punto de acometida o transformador.
2. Reportar esa medición periódicamente a la central.
3. Detectar y reportar **alarmas** de la sub estación (temperatura, disparos de protecciones, fallas de voltaje).

## Mensajes (ver también [10-protocolo-espnow.md](./10-protocolo-espnow.md))

### `SUBSTATION_REPORT` (0x0E)

| Campo | Tipo | Descripción |
|---|---|---|
| `total_current_ma` | `u16` | Corriente total consumida por el conjunto (todos los usos, no solo EV), en mA. |
| `voltage_dv` | `u16` | Voltaje de línea, en décimas de voltio. |

Frecuencia esperada: cada **5–10 s**. La central usa este valor para calcular el presupuesto disponible para EV:

```
consumo_no_EV = total_current_reportado − Σ(corriente real medida por los cargadores activos)
budget_EV = min(limite_configurado_app, capacidad_acometida × factor_seguridad − consumo_no_EV)
```

Si la sub estación no reporta durante **60 s**, la central cae a un **límite estático conservador** (configurado por el administrador del conjunto como fallback) hasta que se restablezca el reporte. Ver [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md).

### `ALARM` (0x0F)

| Campo | Tipo | Descripción |
|---|---|---|
| `code` | `u8` | Código de alarma (tabla a definir con el hardware final: sobretemperatura, disparo de breaker, subvoltaje, etc). |
| `value` | `u16` | Valor asociado a la alarma (ej. temperatura en décimas de grado). |

La central **reenvía toda alarma al servidor sin procesarla** (punto 7 de los requisitos originales) — no toma decisiones de reparto basadas en el código de alarma más allá de, si el hardware lo amerita, aplicar el límite estático conservador de forma preventiva.

## Identidad

La sub estación se trata como un nodo más en el `registry` de la central, con su propio `charger_id` reservado (rango separado del de los cargadores, p. ej. `charger_id = 0x0001` reservado para la sub estación, cargadores desde `0x0002`). Sigue el mismo flujo de `JOIN`/`JOIN_ACK` y descubrimiento de canal que los cargadores.

## Pendiente de definir con el hardware

- Tipo de sensor (transformador de corriente, medidor de energía dedicado tipo PZEM) y su precisión.
- Tabla completa de códigos de alarma.
- Si mide una sola fase o requiere lectura trifásica (el sistema EV es monofásico por decisión de producto, pero la acometida general del conjunto podría ser trifásica — a confirmar con el diseño eléctrico real).
