# Arquitectura general

## Diagrama de contexto

```mermaid
flowchart TB
    subgraph Cloud["Servidor (multi-tenant)"]
        API[API NestJS]
        DB[(PostgreSQL)]
        Broker[Broker MQTT / TLS]
        API --> DB
        API <--> Broker
    end

    subgraph Residente["Dispositivo del residente"]
        PWA[PWA React]
    end

    subgraph Conjunto["Conjunto residencial"]
        Router[Router WiFi del conjunto]
        Central[ESP32 Central\nMicroPython]
        Sub[ESP32 Sub Estación]
        C1[ESP32 Cargador 1]
        C2[ESP32 Cargador 2]
        Cn[ESP32 Cargador n]
    end

    PWA <-->|HTTPS / WebSocket| API
    Broker <-->|MQTT/TLS| Central
    Central <-->|WiFi STA| Router
    Central <-->|ESP-NOW| C1
    Central <-->|ESP-NOW| C2
    Central <-->|ESP-NOW| Cn
    Central <-->|ESP-NOW| Sub
```

Cada conjunto residencial tiene **una ESP32 Central**. El servidor es una única instancia multi-tenant que atiende a todos los conjuntos dados de alta.

## Tres protocolos, tres fronteras

| Enlace | Protocolo | Por qué |
|---|---|---|
| Central ↔ Cargador / Sub estación | **ESP-NOW** | Red aislada, sin depender del router del conjunto. Ver [10-protocolo-espnow.md](./10-protocolo-espnow.md) y [ADR 0001](./adr/0001-espnow-vs-softap.md). |
| Central ↔ Servidor | **MQTT sobre TLS** | Reconexión automática, QoS, Last Will para detectar centrales caídas. Ver [20-protocolo-mqtt.md](./20-protocolo-mqtt.md) y [ADR 0003](./adr/0003-mqtt-vs-websocket.md). |
| PWA ↔ Servidor | **REST + WebSocket** | CRUD estándar más tiempo real para estado de sesiones de carga. Ver [32-api-y-tiempo-real.md](./32-api-y-tiempo-real.md). |

## Responsabilidades de la ESP32 Central

Mapeo directo a los 7 puntos de comunicación pedidos originalmente:

1. **Configuración de carga máxima** — se obtiene del servidor por MQTT (tópico retenido, ver `20-protocolo-mqtt.md`) al conectar y se actualiza cuando el administrador la cambia desde la PWA.
2. **Solicitudes de carga** — un cargador reporta `PLUG_EVENT`; el residente confirma inicio desde la PWA (ver decisión de UX en `50-algoritmo-reparto-carga.md`); la central reenvía `AUTH_REQUEST` al servidor, que valida saldo y responde `AUTH_GRANT`/`AUTH_DENY`.
3. **Autorizaciones a los cargadores** — la central traduce la respuesta del servidor en `AUTH_GRANT`/`AUTH_DENY` por ESP-NOW, incluyendo la corriente asignada y la cuota de energía inicial.
4. **Redistribución de carga** — la central decide localmente (sin depender del servidor, por latencia) cuándo redistribuir, usando el algoritmo de `50-algoritmo-reparto-carga.md`, con commit en dos fases (`SET_LIMIT` → `SET_LIMIT_ACK`).
5. **Consumos** — cada cargador reporta `TELEMETRY` (corriente, energía acumulada) que la central agrega y sube por MQTT en lotes.
6. **Parada remota** — el servidor puede enviar `STOP` para un cargador específico (ej. fraude, mantenimiento); la central lo reenvía por ESP-NOW y espera `STOP_ACK`.
7. **Sub estación** — la central recibe `SUBSTATION_REPORT`/`ALARM` de la sub estación y los reenvía al servidor, además de usarlos para ajustar el presupuesto disponible.

## Vista de capas (hexagonal) en la Central

La central se diseña con **puertos y adaptadores** para que el dominio (algoritmo de reparto, máquina de estados de sesión, protocolo) sea independiente de MicroPython/hardware y testeable en CPython sin flashear. El detalle está en [11-firmware-central.md](./11-firmware-central.md).

```mermaid
flowchart LR
    subgraph Adapters["Adaptadores"]
        ESPNOW[espnow_downlink]
        MQTT[mqtt_uplink]
        NVS[nvs_storage]
        RTC[rtc_clock]
    end
    subgraph Ports["Puertos (interfaces)"]
        P1[DownlinkPort]
        P2[UplinkPort]
        P3[StoragePort]
        P4[ClockPort]
    end
    subgraph Core["Dominio puro"]
        Registry[registry]
        Budget[budget]
        Allocator[allocator]
        Session[session]
        Quota[quota]
        Rebalance[rebalance]
    end
    Orchestrator[app/orchestrator.py]

    ESPNOW -.implementa.-> P1
    MQTT -.implementa.-> P2
    NVS -.implementa.-> P3
    RTC -.implementa.-> P4
    Orchestrator --> P1 & P2 & P3 & P4
    Orchestrator --> Core
```

## Backend y PWA (diseño para fases posteriores)

El servidor sigue la misma filosofía de puertos y adaptadores dentro de NestJS: el dominio de negocio (tarifas, saldo, sesiones, reparto reportado) vive en clases TypeScript puras sin decoradores de framework; los módulos de Nest son adaptadores hacia HTTP, MQTT y PostgreSQL. Ver [30-backend-arquitectura.md](./30-backend-arquitectura.md).

La PWA es un cliente delgado: inicia sesiones de carga, muestra saldo y consumo en vivo, permite recargar por WOMPI. Ver [40-pwa.md](./40-pwa.md).
