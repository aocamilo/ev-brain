# Backend — arquitectura (diseño para fase posterior)

> Implementación pendiente. Este documento fija las decisiones para que la ESP32 Central se diseñe contra un contrato estable.

## Stack

- **NestJS** (TypeScript) como framework de infraestructura.
- **PostgreSQL** como base de datos.
- **Broker MQTT** (EMQX o Mosquitto) para el enlace con las centrales.
- **WOMPI** como pasarela de pagos para recargas de saldo.

## Puertos y adaptadores dentro de NestJS

El dominio de negocio (usuarios, saldo, tarifas, sesiones, conjuntos) se modela en **clases TypeScript puras**, sin decoradores de Nest ni dependencias de infraestructura — testeables con Jest/Vitest sin levantar la aplicación. Los módulos de Nest son adaptadores:

```
apps/api/src/
  domain/                  # entidades y casos de uso puros, sin imports de Nest
    site/
    user/
    charger/
    charging-session/
    balance/
    tariff/
  application/             # casos de uso (orquestan el dominio, definen puertos)
    ports/                  # interfaces: SiteRepository, PaymentGateway, MqttPublisher...
  infrastructure/
    http/                    # controladores Nest, DTOs, guards de auth/roles
    mqtt/                     # adaptador del broker: consume auth/request, publica auth/response
    persistence/              # repositorios PostgreSQL (TypeORM o Prisma, a decidir en su plan)
    payments/                  # adaptador WOMPI
  main.ts
```

Esta es la misma filosofía que el firmware de la central: el dominio no sabe si está corriendo detrás de HTTP, MQTT o un test.

## Multi-tenancy

SaaS multi-tenant: una sola base de datos, aislamiento lógico por `site_id` en cada tabla relevante. Roles:

| Rol | Alcance |
|---|---|
| **Super admin** | Todos los conjuntos. Agrega/quita conjuntos, administradores. |
| **Administrador de conjunto** | Su conjunto: usuarios, cargadores, configuración de carga máxima, tarifa. |
| **Residente** | Su propio usuario: su cargador, su saldo, sus sesiones. |

## Responsabilidades frente a las centrales (vía MQTT)

Ver [20-protocolo-mqtt.md](./20-protocolo-mqtt.md) para el contrato exacto de mensajes. El backend:

- Publica configuración (`config`, retained) cuando el administrador cambia el límite del conjunto.
- Valida saldo al recibir `auth/request` y responde `auth/response` con corriente y cuota otorgadas.
- Descuenta saldo al recibir `sessions/events` (fin de sesión) según energía real consumida y la tarifa del conjunto.
- Detecta centrales caídas por el LWT de `status`.
- Persiste telemetría (`telemetry/batch`) para históricos de consumo, con retención a definir.
- Reenvía comandos de parada (`commands/stop`) originados por el administrador o por reglas de fraude.

## Fuera de alcance de este documento

El modelo de datos completo está en [31-modelo-de-datos.md](./31-modelo-de-datos.md), la API REST/WebSocket en [32-api-y-tiempo-real.md](./32-api-y-tiempo-real.md), y la integración de pagos en [33-pagos-wompi.md](./33-pagos-wompi.md). La elección de ORM, estrategia de migraciones, y el plan de implementación detallado del backend se definirán en un plan propio cuando llegue esa fase.
