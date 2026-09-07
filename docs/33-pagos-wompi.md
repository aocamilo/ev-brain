# Pagos — WOMPI

## Flujo de recarga

```mermaid
sequenceDiagram
    participant U as Residente (PWA)
    participant API as API NestJS
    participant W as WOMPI

    U->>API: POST /me/wallet/topup {amount}
    API->>W: Crear transacción / widget de checkout
    W-->>U: Checkout (redirect o widget embebido)
    U->>W: Completa el pago
    W->>API: Webhook de confirmación
    API->>API: Verifica firma del webhook, acredita saldo
    API-->>U: Notifica saldo actualizado (WebSocket)
```

## Puntos de diseño

- El **saldo se acredita solo al confirmar el webhook**, nunca al redirect del cliente (que puede manipularse o perderse) — el adaptador `infrastructure/payments/wompi.ts` valida la firma del webhook con el secreto de integridad de WOMPI antes de procesar.
- Cada recarga exitosa genera una `WALLET_TRANSACTION` (`type = 'topup'`) con la referencia de WOMPI, para conciliación y soporte.
- Los montos se manejan en centavos (enteros) para evitar errores de punto flotante en el saldo.
- Reintentos e idempotencia del webhook: WOMPI puede reenviar el mismo webhook — el adaptador debe ser idempotente por `wompi_reference` (no acreditar dos veces la misma transacción).

## Fuera de alcance de este documento

Credenciales de integración, ambiente sandbox vs producción, y el detalle de la API de WOMPI se resuelven al implementar el backend, con la documentación oficial de WOMPI como referencia en ese momento.

## Estado de la implementación

Implementado end-to-end (`InitiateTopUpUseCase`, `ConfirmTopUpUseCase`, `WompiPaymentGateway`, `WalletController`, diálogo de recarga en la PWA) — ver el diseño completo en [`docs/superpowers/specs/2026-09-07-wallet-topup-payments-design.md`](./superpowers/specs/2026-09-07-wallet-topup-payments-design.md). Corriendo contra el ambiente Sandbox de Wompi por defecto; pasar a producción es solo cambiar `WOMPI_PUBLIC_KEY`/`WOMPI_INTEGRITY_SECRET`/`WOMPI_EVENTS_SECRET` por las llaves `_prod_` una vez el comercio esté aprobado por Wompi.
