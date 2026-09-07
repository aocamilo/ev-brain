# Recarga de saldo (wallet top-up) vía Wompi — diseño

Estado: aprobado por el usuario en brainstorming, pendiente de plan de implementación.

## Objetivo

Permitir que un residente recargue su saldo (`User.balanceCents`) pagando con Wompi, con la integración diseñada en **puertos y adaptadores** (misma filosofía que el resto del backend, ver [`docs/30-backend-arquitectura.md`](../../30-backend-arquitectura.md)) para poder cambiar de pasarela de pago sin tocar dominio, casos de uso, ni el controlador HTTP — solo un adapter nuevo.

No es un mock propio: usamos el **ambiente Sandbox real de Wompi** (llaves `pub_test_`/`prv_test_`/`test_events_`/`test_integrity_`, obtenidas sin aprobación de negocio) para probar el flujo de punta a punta con dinero falso pero infraestructura real. Pasar a producción es cambiar variables de entorno, no código.

## Fuera de alcance

- Reembolsos / contracargos.
- Recargas recurrentes o suscripciones.
- Métodos de pago que no sean el Widget/Checkout Web de Wompi (PSE, tarjeta, Nequi — todos pasan por el mismo widget, no se diferencian a nivel de nuestro backend).
- Panel de conciliación/soporte para transacciones fallidas (queda como dato en la tabla, sin UI dedicada todavía).

## Flujo

```mermaid
sequenceDiagram
    participant U as Residente (PWA)
    participant API as API NestJS
    participant W as Wompi

    U->>API: POST /me/wallet/topup {amountCents}
    API->>API: crea WalletTransaction (pending), genera reference única
    API->>API: calcula firma de integridad (server-side, nunca expone el secreto)
    API-->>U: { publicKey, amountCents, currency, reference, signature, redirectUrl }
    U->>W: abre Widget de Wompi con esos parámetros
    W-->>U: checkout (tarjeta/PSE/Nequi de prueba en sandbox)
    W->>API: POST /payments/webhooks/wompi (evento transaction.updated)
    API->>API: verifica checksum (X-Event-Checksum), idempotente por reference
    API->>API: si APPROVED: acredita saldo, marca transacción confirmed
    U->>API: GET /me/summary (refresca saldo, poll o al volver del redirect)
```

## Cambios de esquema (Prisma)

`WalletTransaction` gana campos (migración aditiva, no rompe `settleAndClose` que ya la usa para `type: "charge_session"`):

```prisma
model WalletTransaction {
  id               String   @id @default(uuid())
  userId           String
  amountCents      Int
  // "charge_session" | "topup"
  type             String
  sessionId        String?  @unique
  // nuevos:
  // "pending" | "confirmed" | "failed" -- charge_session nace directo en
  // "confirmed" (compatibilidad: default a nivel de aplicación, no de columna,
  // para no forzar un backfill de las filas existentes de charge_session).
  status           String   @default("confirmed")
  provider         String?  // "wompi"
  providerReference String? @unique // idempotencia real: la reference que le dimos a Wompi

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  user    User             @relation(fields: [userId], references: [id])
  session ChargingSession? @relation(fields: [sessionId], references: [id])

  @@index([userId])
}
```

`providerReference` único es la idempotencia real ante reintentos de webhook (Wompi reintenta hasta 3 veces en 24h si no respondemos 200). `updatedAt` nuevo porque una fila pasa de `pending` a `confirmed`/`failed`.

## Puerto: `PaymentGatewayPort`

`apps/api/src/application/ports/payment-gateway.port.ts`:

```ts
export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string; // "COP"
  reference: string;
  signature: string; // integrity signature, ver abajo
  redirectUrl: string;
}

export interface WebhookResult {
  reference: string;
  status: "approved" | "declined" | "voided" | "error";
  providerTransactionId: string;
  amountCents: number;
}

export interface PaymentGatewayPort {
  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams;
  /** Devuelve null si el checksum no es válido -- el caller debe responder 401/400 sin procesar nada. */
  parseWebhookEvent(rawBody: string, headers: Record<string, string>): WebhookResult | null;
}
```

`buildCheckout` es síncrono (solo arma parámetros + firma, no llama a Wompi por red — el Widget hace la llamada real desde el cliente). `parseWebhookEvent` también es síncrono/puro dado el rawBody ya leído por el controlador (necesitamos el body crudo para el checksum, no el JSON reparseado — el controlador debe usar un parser que preserve el string original).

## Adapter real: `WompiPaymentGateway`

`apps/api/src/infrastructure/payments/wompi-payment-gateway.ts`. Config vía env vars:

```
WOMPI_ENV=sandbox|production
WOMPI_PUBLIC_KEY=pub_test_...
WOMPI_INTEGRITY_SECRET=test_integrity_...
WOMPI_EVENTS_SECRET=test_events_...
```

(`WOMPI_PRIVATE_KEY` no hace falta para este flujo — el Widget no requiere llamada server-to-server para crear la transacción, solo la firma de integridad calculada con el integrity secret. Se deja documentado por si una fase futura necesita la Transactions API directa.)

- **Firma de integridad** (para que el Widget no pueda ser manipulado con otro monto): `SHA256(reference + amountCents + currency + WOMPI_INTEGRITY_SECRET)`.
- **Checksum de webhook**: `SHA256(valores de event.signature.properties concatenados + event.timestamp + WOMPI_EVENTS_SECRET)`, comparado contra el header `X-Event-Checksum` (ver [docs de eventos de Wompi](https://docs.wompi.co/en/docs/colombia/eventos/)).
- El adapter no persiste nada — solo verifica/traduce. La persistencia la hacen los casos de uso vía los repos existentes.

## Casos de uso nuevos

`application/use-cases/initiate-top-up.use-case.ts`:
- Input: `{ userId, amountCents }`. Valida `amountCents > 0` (rechaza con `invalid_amount` si no).
- Genera `reference` (`topup_${uuid}`), crea `WalletTransaction` `pending` vía un método nuevo en `WalletTransactionRepository` (puerto nuevo, ver abajo), llama `gateway.buildCheckout(...)`, devuelve los `CheckoutParams` al controller.

`application/use-cases/confirm-top-up.use-case.ts`:
- Input: `{ rawBody, headers }`. Llama `gateway.parseWebhookEvent`; si `null`, retorna `{ ok: false, reason: "invalid_signature" }` (el controller responde 401 y no reintenta nada más).
- Si `status !== "approved"`, marca la transacción `failed` (idempotente) y retorna `{ ok: true }` (200 igual — Wompi no debe reintentar solo porque el pago fue rechazado).
- Si `approved`: busca la `WalletTransaction` `pending` por `providerReference`; si no existe o ya no está `pending`, no hace nada (idempotencia — cubre reintentos del webhook). Si existe y está `pending`: transacción atómica (mismo patrón que `settleAndClose`) que actualiza la fila a `confirmed` y hace `balanceCents: { increment: amountCents }` en `User`.

## Puerto de repositorio nuevo

`application/ports/wallet-transaction.repository.ts`:

```ts
export interface WalletTransactionRepository {
  createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void>;
  confirmTopUp(providerReference: string): Promise<{ ok: true; userId: string; amountCents: number } | { ok: false }>;
  markFailed(providerReference: string): Promise<void>;
}
```

Adapter Prisma: `infrastructure/persistence/repositories/wallet-transaction.prisma-repository.ts`, siguiendo el mismo patrón transaccional de `charging-session.prisma-repository.ts::settleAndClose`.

## HTTP

`infrastructure/http/wallet.controller.ts`:
- `POST /me/wallet/topup` — bajo `SessionGuard` (igual que `MeChargerController`). Body `{ amountCents: number }`, valida con un DTO (mínimo/máximo razonable, ej. entre $5.000 y $2.000.000 COP — a confirmar límites de negocio en el plan). Devuelve 201 con `CheckoutParams`.
- `POST /payments/webhooks/wompi` — **sin** `SessionGuard` (Wompi no manda cookie de sesión; la autenticidad la da el checksum). Necesita el **raw body** — Nest por defecto parsea JSON antes del controller, así que este endpoint necesita `rawBody: true` en `NestFactory.create` + leer `req.rawBody` en vez de `req.body` (ver `main.ts`), o un middleware específico solo para esta ruta. Responde 200 siempre que el checksum sea válido (incluso si el pago fue rechazado), 401 si el checksum no valida.

## Frontend

`BalanceCard` gana un botón "Recargar saldo" → `Dialog` (`components/ui/dialog.tsx`, ya existe) con input de monto → al confirmar, `POST /me/wallet/topup`, y con la respuesta se invoca el script del Widget de Wompi (`checkout.js` de Wompi, cargado dinámicamente) pasándole los `CheckoutParams`. Al volver del redirect (o cerrar el widget), se refresca `useResidentSummary` (ya usa TanStack Query — solo invalidar la query) para reflejar el saldo nuevo; si el webhook aún no llegó, se muestra un estado "confirmando pago…" con reintento de refetch cada pocos segundos durante una ventana corta.

## Seguridad

- El integrity secret y el events secret **nunca** llegan al cliente — solo se usan server-side dentro de `WompiPaymentGateway`.
- El checksum del webhook se verifica **antes** de tocar cualquier dato — un webhook con checksum inválido no debe ni loguear el body completo (podría ser tráfico malicioso).
- `providerReference` único a nivel de base de datos es la última red de seguridad anti doble-acreditación, igual que `sessionId` único ya lo es para `charge_session`.
- El endpoint de webhook queda fuera de cualquier guard de sesión por diseño, pero debe registrar (log) cada intento con checksum inválido para poder auditar abuso.

## Testing

Mismo patrón que el resto del repo: `FakePaymentGateway` y `FakeWalletTransactionRepository` en `application/test-support/fakes.ts`, specs unitarios de `InitiateTopUpUseCase` y `ConfirmTopUpUseCase` cubriendo: monto inválido, checksum inválido, doble entrega del mismo webhook (idempotencia), pago rechazado (`declined`), y el camino feliz completo.

## Configuración pendiente del usuario

Antes de implementar contra Wompi real (aunque sea sandbox), se necesitan las llaves de sandbox del dashboard de comercios de Wompi: `pub_test_...`, `test_events_...`, `test_integrity_...`. Sin ellas, el adapter se puede escribir y testear con fakes, pero no se puede probar end-to-end contra Wompi de verdad.
