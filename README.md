# EV-Brain

Sistema de distribución dinámica de carga para cargadores eléctricos en conjuntos residenciales.

## Estado

- **Arquitectura y diseño**: completos, ver [`docs/`](./docs/) — empezar por [`docs/00-vision-y-alcance.md`](./docs/00-vision-y-alcance.md).
- **Firmware de la ESP32 Central**: implementado y probado, ver [`firmware/central/`](./firmware/central/).
- **Firmware de la ESP32 Cargador**: migrado a MicroPython, ver [`firmware/charger/`](./firmware/charger/). Verificado contra la Central real: descubrimiento de canal, `JOIN`/`JOIN_ACK`, y una autorización de carga real recibida como `AUTH_GRANT` real por ESP-NOW. Pendiente de verificar contra el circuito del Control Pilot conectado y alimentado (calibración, cierre de relés, rebalanceo). Sin sensor de corriente/energía todavía. Ver [`docs/12-firmware-cargador.md`](./docs/12-firmware-cargador.md).
- **Backend (`apps/api`)**: implementado — hexagonal (dominio/aplicación/infraestructura), MQTT real, Postgres real, login con Better Auth (email + OTP; Google pendiente de credenciales). Ver [`docs/32-api-y-tiempo-real.md`](./docs/32-api-y-tiempo-real.md).
- **PWA (`apps/web`)**: implementada — vistas de residente y de administrador del conjunto, shadcn/ui + TanStack Query + React Router, instalable (`vite-plugin-pwa`). Ver [`docs/40-pwa.md`](./docs/40-pwa.md).
- **Firmware de la sub estación**: pendiente, con su contrato ya definido en `docs/`.

## Estructura

```
docs/                       # Arquitectura, protocolos, algoritmos, ADRs
firmware/common/            # Protocolo ESP-NOW compartido (framing, HMAC, anti-replay)
firmware/central/           # Firmware MicroPython de la ESP32 Central
firmware/charger/           # Firmware MicroPython de la ESP32 Cargador
firmware/simulator/         # Simulador de flota (sin hardware) + firmware para una 2ª ESP32
apps/api/                   # Backend NestJS (hexagonal)
apps/web/                   # PWA (Vite + React + shadcn/ui)
```

## Empezar

```bash
pnpm install
pnpm compose:up             # Postgres + Mosquitto
pnpm db:migrate && pnpm db:seed
pnpm dev                    # API en :3000
pnpm dev:web                # PWA en :5173 (proxya /api, /me, /admin a la API)
```

Ver [`docs/41-pwa-verificacion-manual.md`](./docs/41-pwa-verificacion-manual.md) para el recorrido manual completo (login, carga, admin), [`firmware/central/README.md`](./firmware/central/README.md) para desarrollar y desplegar el firmware de la central, y [`docs/42-cargador-verificacion-manual.md`](./docs/42-cargador-verificacion-manual.md) para el recorrido con las dos ESP32 físicas.
