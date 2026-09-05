# Modelo de datos (borrador, diseño para fase posterior)

> Borrador conceptual para validar que el protocolo Central↔Servidor tiene dónde persistir cada dato. El esquema definitivo (tipos exactos, índices, migraciones) se define en el plan de implementación del backend.

## Entidades principales

```mermaid
erDiagram
    SITE ||--o{ USER : tiene
    SITE ||--o{ CHARGER : tiene
    SITE ||--|| CENTRAL : tiene
    SITE ||--o| SUBSTATION : tiene
    USER ||--o| CHARGER : posee
    USER ||--o{ CHARGING_SESSION : inicia
    USER ||--o{ WALLET_TRANSACTION : realiza
    CHARGER ||--o{ CHARGING_SESSION : registra
    SITE ||--|| TARIFF : define

    SITE {
        uuid id PK
        string name
        int max_site_current_ma
        float safety_factor
        int static_fallback_current_ma
    }
    CENTRAL {
        uuid id PK
        uuid site_id FK
        string mqtt_credential_ref
        string last_status
        timestamp last_seen_at
    }
    USER {
        uuid id PK
        uuid site_id FK
        string email
        string role
        int balance_cents
    }
    CHARGER {
        int charger_id
        uuid site_id FK
        uuid user_id FK
        string device_uid
        int max_current_ma
        string status
    }
    SUBSTATION {
        uuid id PK
        uuid site_id FK
        string device_uid
    }
    TARIFF {
        uuid site_id FK
        int price_per_kwh_cents
    }
    CHARGING_SESSION {
        uuid id PK
        int charger_id FK
        uuid user_id FK
        timestamp started_at
        timestamp ended_at
        int total_energy_wh
        int cost_cents
        string end_reason
    }
    WALLET_TRANSACTION {
        uuid id PK
        uuid user_id FK
        int amount_cents
        string type
        string wompi_reference
        timestamp created_at
    }
```

## Notas de diseño

- `CHARGER.charger_id` es el identificador de 16 bits usado en el protocolo ESP-NOW (ver [10-protocolo-espnow.md](./10-protocolo-espnow.md)), único **dentro de un `site_id`**, no globalmente. La clave primaria real de negocio es `(site_id, charger_id)`.
- `CHARGER.device_uid` es el identificador de fábrica del chip, usado solo para aprovisionamiento (asociar un ESP32 físico nuevo a un `charger_id`/usuario la primera vez).
- `USER.balance_cents` es el saldo autoritativo. La cuota de energía (`quota_wh`) que ve la central es una **derivación temporal** de este saldo al momento de autorizar, no una tabla separada — se recalcula en cada `auth/response` y se liquida contra el saldo real al cerrar la sesión (`sessions/events`).
- `WALLET_TRANSACTION` registra tanto recargas WOMPI (`type = 'topup'`) como consumos de sesión (`type = 'charge_session'`), dando trazabilidad completa del saldo.
- Multi-tenancy: toda tabla relevante lleva `site_id`; las políticas de acceso (row-level security de Postgres, o filtrado a nivel de aplicación) se deciden en el plan de implementación del backend.
