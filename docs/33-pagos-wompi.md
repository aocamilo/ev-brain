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

## Conciliación sin webhook (`POST /me/wallet/topup/verify`)

El webhook sigue siendo el camino principal en producción, pero no es el único: al terminar el pago, la PWA manda el id de la transacción a `POST /me/wallet/topup/verify { transactionId }` y la API le pregunta el estado directamente a Wompi (`GET /v1/transactions/:id`, endpoint público) antes de acreditar (`VerifyTopUpUseCase`). Responde `{ status: "confirmed" | "pending" | "failed" }`.

- Existe porque en desarrollo local Wompi **no puede** entregar el webhook a `localhost`, y en producción un webhook puede demorarse o perderse.
- El cliente solo aporta el id: estado, monto y referencia vienen de Wompi. La recarga debe pertenecer al usuario de la sesión y el monto debe coincidir con el solicitado.
- Comparte la idempotencia del webhook (`confirmTopUp` solo acredita filas `pending`), así que verify + webhook de la misma transacción acreditan una sola vez.
- La PWA lo llama desde el callback del widget y también al volver por redirección (`/app?id=...`); reintenta mientras el estado sea `pending` (PSE, Nequi).

## Gotchas del sandbox

- **`redirect-url` local = 403.** El WAF de `checkout.wompi.co` rechaza cualquier checkout cuyo `redirect-url` apunte a `localhost` o a una IP privada, y el widget se queda en el spinner. `WompiPaymentGateway.buildCheckout` omite `redirectUrl` en ese caso.
- **Ambiente por prefijo de llave.** `pub_test_` usa `sandbox.wompi.co`, `pub_prod_` usa `production.wompi.co` (`wompi-config.ts`).
- **Tarjetas de prueba:** `4242 4242 4242 4242` aprueba, `4111 1111 1111 1111` rechaza (cualquier CVC y fecha futura). Nequi: `3991111111` aprueba, `3992222222` rechaza.
- **Probar el webhook real en local:** exponer la API con un túnel (`ngrok http 3000`) y registrar `https://<túnel>/payments/webhooks/wompi` como URL de eventos en el dashboard de Wompi (modo pruebas).

## Fuera de alcance de este documento

Credenciales de integración, ambiente sandbox vs producción, y el detalle de la API de WOMPI se resuelven al implementar el backend, con la documentación oficial de WOMPI como referencia en ese momento.

## Estado de la implementación

Implementado end-to-end (`InitiateTopUpUseCase`, `ConfirmTopUpUseCase`, `WompiPaymentGateway`, `WalletController`, diálogo de recarga en la PWA) — ver el diseño completo en [`docs/superpowers/specs/2026-09-07-wallet-topup-payments-design.md`](./superpowers/specs/2026-09-07-wallet-topup-payments-design.md). Corriendo contra el ambiente Sandbox de Wompi por defecto; pasar a producción es solo cambiar `WOMPI_PUBLIC_KEY`/`WOMPI_INTEGRITY_SECRET`/`WOMPI_EVENTS_SECRET` por las llaves `_prod_` una vez el comercio esté aprobado por Wompi.
