# Glosario y modelo de dominio

## Términos del negocio

| Término | Significado |
|---|---|
| **Conjunto** (site) | Un conjunto residencial dado de alta en el sistema. Tiene una ESP32 Central, una acometida con límite de corriente, y N cargadores. |
| **Residente** (user) | Persona con cuenta en la PWA, saldo prepago, y (típicamente) un cargador asociado. |
| **Cargador** (charger) | Punto de carga físico con su ESP32. Identificado por un `charger_id` único dentro del conjunto y un `device_uid` global (para aprovisionamiento). |
| **Sesión de carga** (charging session) | Periodo desde que un cargador es autorizado a cargar hasta que termina (por el usuario, por agotar cuota, por corte remoto o por desconexión del vehículo). |
| **Saldo** (balance) | Crédito prepago del usuario, en la moneda del conjunto. Se recarga por WOMPI. |
| **Cuota de energía** (energy quota) | Crédito en Wh que la central le da a una sesión activa, calculado por el servidor a partir del saldo. Ver [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md). |
| **Presupuesto** (budget) | Corriente total disponible en un instante para repartir entre todas las sesiones activas del conjunto. |
| **Tarifa** (tariff) | Precio por kWh configurado por conjunto. |

## Términos técnicos

| Término | Significado |
|---|---|
| **Control Pilot (CP)** | Señal PWM definida por IEC 61851-1 entre el cargador y el vehículo. Su duty cycle codifica la corriente máxima ofrecida al vehículo. |
| **Duty cycle** | Ciclo de trabajo del PWM del CP. `corriente_A = duty% × 0.6`, con mínimo 10 % (6 A) y máximo 85 %. |
| **Estados CP** | A (nada conectado), B (vehículo conectado, no cargando), C (cargando), D (cargando con ventilación requerida), E/F (error). |
| **Peer (ESP-NOW)** | Dispositivo remoto registrado para envío unicast por ESP-NOW. Máximo 20 simultáneos en el chip. |
| **Identidad lógica** | `charger_id` de 16 bits usado en el protocolo de aplicación, independiente de la MAC física. Ver [ADR 0004](./adr/0004-identidad-logica-vs-mac.md). |
| **Commit en dos fases** | Protocolo de rebalanceo: se reduce a los activos, se espera confirmación y asentamiento, y solo entonces se autoriza al nuevo. Ver [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md). |
| **LWT (Last Will and Testament)** | Mensaje MQTT que el broker publica automáticamente si la central se desconecta sin avisar; así el servidor detecta centrales caídas. |

## Máquina de estados de una sesión de carga

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> PLUGGED: PLUG_EVENT
    PLUGGED --> PENDING_AUTH: usuario inicia desde la PWA
    PENDING_AUTH --> AUTHORIZED: AUTH_GRANT del servidor
    PENDING_AUTH --> IDLE: AUTH_DENY (sin saldo)
    AUTHORIZED --> CHARGING: cargador confirma inicio (estado CP=C)
    CHARGING --> SUSPENDED: rebalanceo reduce a 0 temporalmente,\no heartbeat perdido 10s
    SUSPENDED --> CHARGING: se restablece corriente / heartbeat
    CHARGING --> FINISHED: usuario detiene, cuota agotada,\nSTOP remoto, o vehículo desconectado
    SUSPENDED --> FINISHED: heartbeat perdido 30s (corte por failsafe)
    FINISHED --> [*]
```

Esta FSM vive en `core/session.py` del firmware de la central (dominio puro, sin dependencias de hardware) y se documenta en detalle en [11-firmware-central.md](./11-firmware-central.md).

## Identificadores

- **`site_id`**: UUID del conjunto, asignado por el servidor al darlo de alta. Vive en la clave HMAC de sitio (ver [60-seguridad.md](./60-seguridad.md)).
- **`charger_id`**: entero de 16 bits, único dentro del conjunto. Asignado por la central en el `JOIN_ACK` la primera vez que un cargador se une; persistido en NVS tanto en la central como en el cargador.
- **`device_uid`**: identificador de fábrica del ESP32 (derivado del chip ID), usado solo durante aprovisionamiento para que el servidor sepa qué hardware físico corresponde a qué `charger_id`/usuario.
