# Visión y alcance

## Qué es EV-Brain

Sistema de **distribución dinámica de carga eléctrica** para flotas de cargadores de vehículos eléctricos instalados en conjuntos residenciales. La acometida eléctrica de un conjunto tiene un límite fijo de potencia que casi nunca alcanza para que todos los cargadores instalados operen simultáneamente a su corriente máxima. EV-Brain reparte en tiempo real el presupuesto de corriente disponible entre los vehículos que están cargando, ajustándolo dinámicamente según cuántos vehículos hay conectados y cuánta corriente está consumiendo el resto del conjunto (ascensores, iluminación, zonas comunes).

Además de repartir carga, el sistema resuelve el problema de negocio completo: cada cargador está asociado a un usuario/residente con saldo prepago, y solo se autoriza una sesión de carga si el usuario tiene saldo suficiente. Los pagos se recargan por WOMPI desde una PWA.

## Piezas del sistema

| Pieza | Qué hace | Estado |
|---|---|---|
| **ESP32 Central** | Nodo instalado en el cuarto técnico del conjunto. Orquesta el reparto de carga entre todos los cargadores del conjunto y es el único puente hacia el servidor. | En diseño/construcción (este repositorio, primera fase) |
| **ESP32 Cargador** | Una por cada punto de carga. Controla el Control Pilot (PWM) hacia el vehículo, mide corriente/energía, abre/cierra el contactor. | Migrado a MicroPython (`firmware/charger/`), verificado contra la Central real; sensor de corriente/energía pendiente |
| **ESP32 Sub estación** | Mide el consumo eléctrico total del conjunto (no solo el de los EV) y reporta alarmas de la sub estación (temperatura, disparos de protecciones). | Hardware en diseño |
| **App (servidor central)** | SaaS multi-tenant. Administra conjuntos residenciales, usuarios, saldo prepago, recargas WOMPI, monitoreo en tiempo real de todas las centrales. Backend NestJS + PostgreSQL, PWA como cliente. | Se diseña después de la central |

## Por qué existe cada frontera

- **Central ↔ Cargadores**: red aislada por radio (ESP-NOW). Los cargadores no dependen de la infraestructura WiFi del conjunto, que está fuera del control del operador del sistema.
- **Central ↔ App**: MQTT sobre TLS a través del WiFi del conjunto. Es el único punto donde el sistema depende de conectividad a Internet, y está diseñado para operar en modo degradado (autónomo, sin autorizar sesiones nuevas) si esa conexión se cae.
- **App ↔ Usuario**: PWA para no depender de tiendas de aplicaciones móviles.

## Alcance de este documento y de la primera fase de implementación

Esta primera fase de arquitectura cubre **el sistema completo a nivel de diseño** (para que las piezas encajen), pero la primera fase de **implementación** se limita a:

1. Los documentos de arquitectura (`docs/`).
2. El firmware MicroPython de la **ESP32 Central**, incluyendo su dominio de reparto de carga, protocolo ESP-NOW, cliente MQTT, y un simulador de flota para probarlo sin 60 cargadores físicos.

El firmware del cargador ya se migró a MicroPython y se documenta en [`docs/12-firmware-cargador.md`](./12-firmware-cargador.md) (implementado, con partes pendientes de verificar contra hardware CP real). El firmware de la sub estación (hardware aún en diseño) queda definido por **contrato**, pendiente de implementación.

## Restricciones de partida

- Escala objetivo: **21 a 60 cargadores** por ESP32 Central.
- Acometida **monofásica**, un solo límite de corriente (no hay balanceo de fases).
- Central sobre **ESP32-WROOM sin PSRAM** (~100 KB de heap disponible), con la puerta abierta a migrar a WROVER/S3 si la escala lo exige.
- Los cargadores existentes siguen el estándar **IEC 61851-1** (Control Pilot PWM) para comunicarse con el vehículo.
