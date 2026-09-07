# Recarga de saldo vía Wompi (ports/adapters) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar la recarga de saldo lista para producción usando Wompi, con la pasarela de pago detrás de un puerto (`PaymentGatewayPort`) para poder cambiar de proveedor sin tocar dominio, casos de uso ni el controlador HTTP.

**Architecture:** Arquitectura hexagonal existente en `apps/api` (`domain/` puro → `application/` casos de uso + puertos → `infrastructure/` adapters Nest/Prisma/MQTT). Se agrega un puerto nuevo (`PaymentGatewayPort`) con un adapter real (`WompiPaymentGateway`, Widget/Checkout Web de Wompi) apuntado a sandbox por defecto, y un puerto de persistencia nuevo (`WalletTransactionRepository`) siguiendo el mismo patrón transaccional que `ChargingSessionRepository.settleAndClose`.

**Tech Stack:** NestJS, Prisma, Jest, `node:crypto` (SHA256 para firmas/checksums), React + TanStack Query + shadcn en el frontend, script `widget.js` de Wompi cargado dinámicamente.

**Spec:** [`docs/superpowers/specs/2026-09-07-wallet-topup-payments-design.md`](../specs/2026-09-07-wallet-topup-payments-design.md)

## Global Constraints

- `amountCents` de una recarga: mínimo `500_000` (COP $5.000), máximo `500_000_000` (COP $5.000.000) — valores de negocio provisionales, ajustables después sin cambiar el diseño.
- El integrity secret y el events secret de Wompi **nunca** se exponen al frontend — solo viven en `WompiPaymentGateway` (server-side).
- Todas las clases de `application/` (casos de uso, puertos) son TS puro, sin decoradores de Nest — los adapters de `infrastructure/` son los únicos que llevan `@Injectable()`.
- `providerReference` es único en base de datos — es la idempotencia real ante reintentos de webhook de Wompi (hasta 3 en 24h si no respondemos 200).
- Nombres de campo en JSON hacia/desde Wompi usan snake_case (`amount_in_cents`, `redirect_url`) porque son el contrato externo de Wompi, no el nuestro — todo lo demás en el código sigue camelCase como el resto del repo.

---

### Task 1: Dominio — función pura `credit`

**Files:**
- Modify: `apps/api/src/domain/user/user.ts`
- Test: `apps/api/src/domain/user/user.spec.ts`

**Interfaces:**
- Produces: `credit(balanceCents: number, amountCents: number): number`

- [ ] **Step 1: Escribir el test que falla**

Agregar al final de `apps/api/src/domain/user/user.spec.ts`:

```ts
import { credit, debit } from "./user";

describe("credit", () => {
  it("adds the amount to the balance", () => {
    expect(credit(50_000, 4_500)).toBe(54_500);
  });

  it("leaves the balance unchanged when crediting zero", () => {
    expect(credit(50_000, 0)).toBe(50_000);
  });
});
```

(Cambiar el `import { debit } from "./user";` existente arriba del archivo por el `import { credit, debit } from "./user";` de arriba, en vez de duplicarlo.)

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `pnpm --filter api test -- user.spec.ts`
Expected: FAIL — `credit` no existe en `./user`.

- [ ] **Step 3: Implementar**

Agregar en `apps/api/src/domain/user/user.ts`, debajo de `debit`:

```ts
export function credit(balanceCents: number, amountCents: number): number {
  return balanceCents + amountCents;
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `pnpm --filter api test -- user.spec.ts`
Expected: PASS, 5 tests (3 de `debit` + 2 de `credit`).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/domain/user/user.ts apps/api/src/domain/user/user.spec.ts
git commit -m "feat(domain): add credit() for wallet top-ups"
```

---

### Task 2: Esquema Prisma — campos nuevos en `WalletTransaction`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: migración generada por Prisma bajo `apps/api/prisma/migrations/`

**Interfaces:**
- Produces: columnas `WalletTransaction.status` (String, default `"confirmed"`), `WalletTransaction.provider` (String?), `WalletTransaction.providerReference` (String?, único), `WalletTransaction.updatedAt` (DateTime).

- [ ] **Step 1: Editar el modelo**

En `apps/api/prisma/schema.prisma`, reemplazar el modelo `WalletTransaction` completo:

```prisma
model WalletTransaction {
  id          String   @id @default(uuid())
  userId      String
  // Negativo para consumo de sesión, positivo para recargas.
  amountCents Int
  // "charge_session" | "topup"
  type        String
  // Único: segunda red de seguridad anti doble-cobro, además de openKey.
  sessionId   String?  @unique
  // "pending" | "confirmed" | "failed" -- charge_session nace directo en
  // "confirmed" vía el default de columna (no requiere backfill de las
  // filas existentes).
  status      String   @default("confirmed")
  // Nombre de la pasarela ("wompi") -- null para charge_session.
  provider           String?
  // La reference que le dimos a Wompi al iniciar el checkout. Único: es la
  // idempotencia real ante reintentos del webhook.
  providerReference  String?  @unique
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  user    User             @relation(fields: [userId], references: [id])
  session ChargingSession? @relation(fields: [sessionId], references: [id])

  @@index([userId])
}
```

- [ ] **Step 2: Generar y aplicar la migración**

Requiere Docker/Postgres corriendo (`docker compose up -d` desde la raíz del repo si no está arriba).

Run: `pnpm --filter api prisma migrate dev --name wallet_transaction_topup_fields`
Expected: crea `apps/api/prisma/migrations/<timestamp>_wallet_transaction_topup_fields/migration.sql`, aplica sin errores, regenera el cliente de Prisma.

- [ ] **Step 3: Verificar que el resto de la suite sigue pasando**

Run: `pnpm --filter api test`
Expected: PASS — el default de columna (`"confirmed"`) no rompe `settleAndClose`, que sigue creando filas `charge_session` sin pasar `status` explícito.

- [ ] **Step 4: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/
git commit -m "feat(db): add topup fields to WalletTransaction"
```

---

### Task 3: Puertos — `PaymentGatewayPort` y `WalletTransactionRepository`

**Files:**
- Create: `apps/api/src/application/ports/payment-gateway.port.ts`
- Create: `apps/api/src/application/ports/wallet-transaction.repository.ts`
- Modify: `apps/api/src/application/tokens.ts`

**Interfaces:**
- Produces: `PaymentGatewayPort`, `CheckoutParams`, `WebhookResult`, `WalletTransactionRepository`, tokens `PAYMENT_GATEWAY`, `WALLET_TRANSACTION_REPOSITORY`.

- [ ] **Step 1: Crear el puerto de la pasarela**

`apps/api/src/application/ports/payment-gateway.port.ts`:

```ts
/**
 * Puerto de pasarela de pago. WompiPaymentGateway es hoy el único adapter
 * (infrastructure/payments/wompi-payment-gateway.ts) -- cualquier pasarela
 * futura solo necesita implementar esta misma interfaz, sin tocar dominio,
 * casos de uso, ni el controlador HTTP.
 */
export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string;
  reference: string;
  /** Firma de integridad para que el checkout no pueda manipularse con otro monto. */
  signature: string;
  redirectUrl: string;
}

export type WebhookTransactionStatus = "approved" | "declined" | "voided" | "error";

export interface WebhookResult {
  reference: string;
  status: WebhookTransactionStatus;
  providerTransactionId: string;
  amountCents: number;
}

export interface PaymentGatewayPort {
  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams;
  /** Devuelve null si el checksum no es válido -- el caller no debe procesar nada en ese caso. */
  parseWebhookEvent(rawBody: string, headers: Record<string, string>): WebhookResult | null;
}
```

- [ ] **Step 2: Crear el puerto de repositorio**

`apps/api/src/application/ports/wallet-transaction.repository.ts`:

```ts
export type ConfirmTopUpResult = { ok: true; userId: string; amountCents: number } | { ok: false; reason: "not_found" | "not_pending" };

export interface WalletTransactionRepository {
  createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void>;
  /**
   * Idempotente: si la fila ya no está "pending" (doble entrega del
   * webhook) o no existe, retorna { ok: false } sin tocar el saldo.
   */
  confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult>;
  markFailed(providerReference: string): Promise<void>;
}
```

- [ ] **Step 3: Agregar los tokens**

En `apps/api/src/application/tokens.ts`, agregar al final:

```ts
export const PAYMENT_GATEWAY = Symbol("PaymentGatewayPort");
export const WALLET_TRANSACTION_REPOSITORY = Symbol("WalletTransactionRepository");
```

- [ ] **Step 4: Verificar que compila**

Run: `pnpm --filter api build`
Expected: sin errores (estos archivos no se usan todavía en ningún lado, solo deben tipar bien solos).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/application/ports/payment-gateway.port.ts apps/api/src/application/ports/wallet-transaction.repository.ts apps/api/src/application/tokens.ts
git commit -m "feat(application): add PaymentGatewayPort and WalletTransactionRepository ports"
```

---

### Task 4: Fakes para tests

**Files:**
- Modify: `apps/api/src/application/test-support/fakes.ts`

**Interfaces:**
- Consumes: `PaymentGatewayPort`, `CheckoutParams`, `WebhookResult` de Task 3; `WalletTransactionRepository`, `ConfirmTopUpResult` de Task 3.
- Produces: `FakePaymentGateway`, `FakeWalletTransactionRepository`.

- [ ] **Step 1: Agregar los imports**

En `apps/api/src/application/test-support/fakes.ts`, agregar a los imports existentes:

```ts
import { CheckoutParams, PaymentGatewayPort, WebhookResult } from "../ports/payment-gateway.port";
import { ConfirmTopUpResult, WalletTransactionRepository } from "../ports/wallet-transaction.repository";
```

- [ ] **Step 2: Agregar los fakes**

Al final del archivo:

```ts
export class FakePaymentGateway implements PaymentGatewayPort {
  checkouts: Array<{ reference: string; amountCents: number; redirectUrl: string }> = [];
  /** El test setea esto antes de llamar parseWebhookEvent para simular la respuesta del adapter real. */
  nextWebhookResult: WebhookResult | null = null;

  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams {
    this.checkouts.push(input);
    return {
      publicKey: "pub_test_fake",
      amountCents: input.amountCents,
      currency: "COP",
      reference: input.reference,
      signature: "fake-signature",
      redirectUrl: input.redirectUrl,
    };
  }

  parseWebhookEvent(_rawBody: string, _headers: Record<string, string>): WebhookResult | null {
    return this.nextWebhookResult;
  }
}

export class FakeWalletTransactionRepository implements WalletTransactionRepository {
  private pending = new Map<string, { userId: string; amountCents: number; status: "pending" | "confirmed" | "failed" }>();

  async createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void> {
    this.pending.set(input.providerReference, { userId: input.userId, amountCents: input.amountCents, status: "pending" });
  }

  async confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult> {
    const record = this.pending.get(providerReference);
    if (!record) return { ok: false, reason: "not_found" };
    if (record.status !== "pending") return { ok: false, reason: "not_pending" };
    record.status = "confirmed";
    return { ok: true, userId: record.userId, amountCents: record.amountCents };
  }

  async markFailed(providerReference: string): Promise<void> {
    const record = this.pending.get(providerReference);
    if (record) record.status = "failed";
  }
}
```

- [ ] **Step 3: Verificar que compila**

Run: `pnpm --filter api build`
Expected: sin errores.

- [ ] **Step 4: Commit**

```bash
git add apps/api/src/application/test-support/fakes.ts
git commit -m "test(application): add fakes for PaymentGatewayPort and WalletTransactionRepository"
```

---

### Task 5: `InitiateTopUpUseCase`

**Files:**
- Create: `apps/api/src/application/use-cases/initiate-top-up.use-case.ts`
- Test: `apps/api/src/application/use-cases/initiate-top-up.use-case.spec.ts`

**Interfaces:**
- Consumes: `PaymentGatewayPort`, `WalletTransactionRepository` (Task 3/4).
- Produces: `InitiateTopUpUseCase`, `InitiateTopUpResult = { ok: true; checkout: CheckoutParams } | { ok: false; reason: "invalid_amount" }`.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/application/use-cases/initiate-top-up.use-case.spec.ts`:

```ts
import { InitiateTopUpUseCase } from "./initiate-top-up.use-case";
import { FakePaymentGateway, FakeWalletTransactionRepository } from "../test-support/fakes";

const REDIRECT_URL = "https://app.example.com/wallet/return";

describe("InitiateTopUpUseCase", () => {
  it("rejects a non-positive amount without touching the gateway or repository", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new InitiateTopUpUseCase(gateway, walletRepo, REDIRECT_URL);

    const result = await useCase.execute({ userId: "user-1", amountCents: 0 });

    expect(result).toEqual({ ok: false, reason: "invalid_amount" });
    expect(gateway.checkouts).toHaveLength(0);
  });

  it("creates a pending transaction and returns the checkout params", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new InitiateTopUpUseCase(gateway, walletRepo, REDIRECT_URL);

    const result = await useCase.execute({ userId: "user-1", amountCents: 500_000 });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.checkout.amountCents).toBe(500_000);
    expect(result.checkout.redirectUrl).toBe(REDIRECT_URL);
    expect(gateway.checkouts).toEqual([{ reference: result.checkout.reference, amountCents: 500_000, redirectUrl: REDIRECT_URL }]);

    const confirmed = await walletRepo.confirmTopUp(result.checkout.reference);
    expect(confirmed).toEqual({ ok: true, userId: "user-1", amountCents: 500_000 });
  });
});
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `pnpm --filter api test -- initiate-top-up.use-case.spec.ts`
Expected: FAIL — el módulo `./initiate-top-up.use-case` no existe.

- [ ] **Step 3: Implementar**

`apps/api/src/application/use-cases/initiate-top-up.use-case.ts`:

```ts
import { randomUUID } from "node:crypto";
import { CheckoutParams, PaymentGatewayPort } from "../ports/payment-gateway.port";
import { WalletTransactionRepository } from "../ports/wallet-transaction.repository";

export interface InitiateTopUpInput {
  userId: string;
  amountCents: number;
}

export type InitiateTopUpResult = { ok: true; checkout: CheckoutParams } | { ok: false; reason: "invalid_amount" };

export class InitiateTopUpUseCase {
  constructor(
    private readonly gateway: PaymentGatewayPort,
    private readonly walletRepo: WalletTransactionRepository,
    private readonly redirectUrl: string,
  ) {}

  async execute(input: InitiateTopUpInput): Promise<InitiateTopUpResult> {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
      return { ok: false, reason: "invalid_amount" };
    }

    const reference = `topup_${randomUUID()}`;
    await this.walletRepo.createPendingTopUp({ userId: input.userId, amountCents: input.amountCents, providerReference: reference });
    const checkout = this.gateway.buildCheckout({ reference, amountCents: input.amountCents, redirectUrl: this.redirectUrl });

    return { ok: true, checkout };
  }
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `pnpm --filter api test -- initiate-top-up.use-case.spec.ts`
Expected: PASS, 2 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/application/use-cases/initiate-top-up.use-case.ts apps/api/src/application/use-cases/initiate-top-up.use-case.spec.ts
git commit -m "feat(application): add InitiateTopUpUseCase"
```

---

### Task 6: `ConfirmTopUpUseCase`

**Files:**
- Create: `apps/api/src/application/use-cases/confirm-top-up.use-case.ts`
- Test: `apps/api/src/application/use-cases/confirm-top-up.use-case.spec.ts`

**Interfaces:**
- Consumes: `PaymentGatewayPort`, `WalletTransactionRepository`, `UserRepository` (para incrementar saldo -- ver nota abajo, se agrega método al repo Prisma en Task 8, la interfaz de puerto `UserRepository` ya existe pero necesita un método nuevo).
- Produces: `ConfirmTopUpUseCase`, `ConfirmTopUpResult = { ok: true } | { ok: false; reason: "invalid_signature" | "not_found" | "already_processed" }`.

Nota de diseño: `WalletTransactionRepository.confirmTopUp` (Task 3) ya hace, en el adapter real, la transacción atómica completa (marcar `confirmed` + incrementar `balanceCents` del usuario) -- igual que `ChargingSessionRepository.settleAndClose` hace la suya. El caso de uso no necesita inyectar `UserRepository` por separado; toda la atomicidad vive en el adapter Prisma de `WalletTransactionRepository` (Task 8). Esto evita partir una operación que debe ser una sola transacción de base de datos en dos llamadas a puertos distintos.

- [ ] **Step 1: Escribir el test que falla**

`apps/api/src/application/use-cases/confirm-top-up.use-case.spec.ts`:

```ts
import { ConfirmTopUpUseCase } from "./confirm-top-up.use-case";
import { FakePaymentGateway, FakeWalletTransactionRepository } from "../test-support/fakes";

describe("ConfirmTopUpUseCase", () => {
  it("returns invalid_signature and does nothing when the gateway rejects the checksum", async () => {
    const gateway = new FakePaymentGateway();
    gateway.nextWebhookResult = null;
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("marks the transaction failed and returns ok when the payment was declined", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "declined", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: true });
    expect(await walletRepo.confirmTopUp("topup_1")).toEqual({ ok: false, reason: "not_pending" });
  });

  it("confirms and credits the balance when the payment was approved", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: true });
    expect(await walletRepo.confirmTopUp("topup_1")).toEqual({ ok: false, reason: "not_pending" });
  });

  it("is idempotent: a repeated approved webhook for an already-confirmed reference is a no-op", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    await useCase.execute({ rawBody: "{}", headers: {} });
    const secondDelivery = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(secondDelivery).toEqual({ ok: true });
  });
});
```

- [ ] **Step 2: Correr el test y verificar que falla**

Run: `pnpm --filter api test -- confirm-top-up.use-case.spec.ts`
Expected: FAIL — el módulo `./confirm-top-up.use-case` no existe.

- [ ] **Step 3: Implementar**

`apps/api/src/application/use-cases/confirm-top-up.use-case.ts`:

```ts
import { PaymentGatewayPort } from "../ports/payment-gateway.port";
import { WalletTransactionRepository } from "../ports/wallet-transaction.repository";

export interface ConfirmTopUpInput {
  rawBody: string;
  headers: Record<string, string>;
}

export type ConfirmTopUpResult = { ok: true } | { ok: false; reason: "invalid_signature" };

/**
 * Invocado por el controller del webhook de Wompi. Responde { ok: true }
 * tanto si el pago fue aprobado como rechazado -- Wompi no debe reintentar
 * en ninguno de los dos casos, solo cuando la firma no es válida o hay un
 * error nuestro (ese caso no lo cubre este método: si algo lanza, el
 * controller debe dejarlo propagar para responder 5xx y que Wompi reintente).
 */
export class ConfirmTopUpUseCase {
  constructor(
    private readonly gateway: PaymentGatewayPort,
    private readonly walletRepo: WalletTransactionRepository,
  ) {}

  async execute(input: ConfirmTopUpInput): Promise<ConfirmTopUpResult> {
    const event = this.gateway.parseWebhookEvent(input.rawBody, input.headers);
    if (!event) return { ok: false, reason: "invalid_signature" };

    if (event.status !== "approved") {
      await this.walletRepo.markFailed(event.reference);
      return { ok: true };
    }

    // confirmTopUp ya es idempotente (Task 3/8): una reference que no está
    // "pending" (porque ya se confirmó o falló antes) es un no-op seguro.
    await this.walletRepo.confirmTopUp(event.reference);
    return { ok: true };
  }
}
```

- [ ] **Step 4: Correr el test y verificar que pasa**

Run: `pnpm --filter api test -- confirm-top-up.use-case.spec.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/application/use-cases/confirm-top-up.use-case.ts apps/api/src/application/use-cases/confirm-top-up.use-case.spec.ts
git commit -m "feat(application): add ConfirmTopUpUseCase"
```

---

### Task 7: Adapter `WompiPaymentGateway`

**Files:**
- Create: `apps/api/src/infrastructure/payments/wompi-config.ts`
- Create: `apps/api/src/infrastructure/payments/wompi-payment-gateway.ts`
- Test: `apps/api/src/infrastructure/payments/wompi-payment-gateway.spec.ts`

**Interfaces:**
- Consumes: `PaymentGatewayPort`, `CheckoutParams`, `WebhookResult` (Task 3).
- Produces: `loadWompiConfig()`, `WompiConfig`, `WompiPaymentGateway`.

- [ ] **Step 1: Config desde env vars**

`apps/api/src/infrastructure/payments/wompi-config.ts`:

```ts
export interface WompiConfig {
  publicKey: string;
  integritySecret: string;
  eventsSecret: string;
}

export function loadWompiConfig(): WompiConfig {
  return {
    publicKey: process.env.WOMPI_PUBLIC_KEY ?? "",
    integritySecret: process.env.WOMPI_INTEGRITY_SECRET ?? "",
    eventsSecret: process.env.WOMPI_EVENTS_SECRET ?? "",
  };
}
```

- [ ] **Step 2: Escribir el test que falla**

`apps/api/src/infrastructure/payments/wompi-payment-gateway.spec.ts`:

```ts
import { createHash } from "node:crypto";
import { WompiPaymentGateway } from "./wompi-payment-gateway";

const CONFIG = { publicKey: "pub_test_abc", integritySecret: "test_integrity_xyz", eventsSecret: "test_events_xyz" };

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

describe("WompiPaymentGateway", () => {
  describe("buildCheckout", () => {
    it("computes the integrity signature over reference + amount + currency + secret", () => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const checkout = gateway.buildCheckout({ reference: "topup_1", amountCents: 500_000, redirectUrl: "https://app.example.com/return" });

      expect(checkout).toEqual({
        publicKey: "pub_test_abc",
        amountCents: 500_000,
        currency: "COP",
        reference: "topup_1",
        signature: sha256Hex(`topup_1500000COPtest_integrity_xyz`),
        redirectUrl: "https://app.example.com/return",
      });
    });
  });

  describe("parseWebhookEvent", () => {
    function buildEvent(overrides?: Partial<{ status: string; reference: string; amountInCents: number; id: string; timestamp: number }>) {
      const timestamp = overrides?.timestamp ?? 1_700_000_000;
      const transaction = {
        id: overrides?.id ?? "tx-1",
        status: overrides?.status ?? "APPROVED",
        amount_in_cents: overrides?.amountInCents ?? 500_000,
        reference: overrides?.reference ?? "topup_1",
      };
      const properties = ["transaction.id", "transaction.status", "transaction.amount_in_cents"];
      const checksumInput = properties.map((p) => String(transaction[p.split(".")[1] as keyof typeof transaction])).join("") + timestamp + CONFIG.eventsSecret;
      const checksum = sha256Hex(checksumInput);
      const body = { event: "transaction.updated", data: { transaction }, sent_at: new Date().toISOString(), timestamp, signature: { properties, checksum } };
      return { body: JSON.stringify(body), checksum };
    }

    it("returns null when the checksum header does not match", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body } = buildEvent();

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": "not-the-real-checksum" });

      expect(result).toBeNull();
    });

    it("parses an approved event with a valid checksum", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent({ status: "APPROVED" });

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": checksum });

      expect(result).toEqual({ reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 });
    });

    it("maps DECLINED to the declined status", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent({ status: "DECLINED" });

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": checksum });

      expect(result?.status).toBe("declined");
    });
  });
});
```

- [ ] **Step 3: Correr el test y verificar que falla**

Run: `pnpm --filter api test -- wompi-payment-gateway.spec.ts`
Expected: FAIL — el módulo `./wompi-payment-gateway` no existe.

- [ ] **Step 4: Implementar**

`apps/api/src/infrastructure/payments/wompi-payment-gateway.ts`:

```ts
import { createHash } from "node:crypto";
import { CheckoutParams, PaymentGatewayPort, WebhookResult, WebhookTransactionStatus } from "../../application/ports/payment-gateway.port";
import { WompiConfig } from "./wompi-config";

const CURRENCY = "COP";

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function statusFromWompi(status: string): WebhookTransactionStatus {
  switch (status) {
    case "APPROVED":
      return "approved";
    case "DECLINED":
      return "declined";
    case "VOIDED":
      return "voided";
    default:
      return "error";
  }
}

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), obj);
}

interface WompiWebhookPayload {
  data: { transaction: { id: string; status: string; amount_in_cents: number; reference: string } };
  timestamp: number;
  signature: { properties: string[]; checksum: string };
}

export class WompiPaymentGateway implements PaymentGatewayPort {
  constructor(private readonly config: WompiConfig) {}

  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams {
    const signature = sha256Hex(`${input.reference}${input.amountCents}${CURRENCY}${this.config.integritySecret}`);
    return {
      publicKey: this.config.publicKey,
      amountCents: input.amountCents,
      currency: CURRENCY,
      reference: input.reference,
      signature,
      redirectUrl: input.redirectUrl,
    };
  }

  parseWebhookEvent(rawBody: string, headers: Record<string, string>): WebhookResult | null {
    const payload = JSON.parse(rawBody) as WompiWebhookPayload;
    const receivedChecksum = headers["x-event-checksum"] ?? headers["X-Event-Checksum"];
    if (!receivedChecksum) return null;

    const concatenatedProperties = payload.signature.properties
      .map((property) => String(getPath({ transaction: payload.data.transaction }, property) ?? ""))
      .join("");
    const expectedChecksum = sha256Hex(`${concatenatedProperties}${payload.timestamp}${this.config.eventsSecret}`);
    if (expectedChecksum !== receivedChecksum) return null;

    const { transaction } = payload.data;
    return {
      reference: transaction.reference,
      status: statusFromWompi(transaction.status),
      providerTransactionId: transaction.id,
      amountCents: transaction.amount_in_cents,
    };
  }
}
```

- [ ] **Step 5: Correr el test y verificar que pasa**

Run: `pnpm --filter api test -- wompi-payment-gateway.spec.ts`
Expected: PASS, 4 tests.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/infrastructure/payments/
git commit -m "feat(infrastructure): add real WompiPaymentGateway adapter"
```

---

### Task 8: Adapter de persistencia `WalletTransactionPrismaRepository`

**Files:**
- Create: `apps/api/src/infrastructure/persistence/repositories/wallet-transaction.prisma-repository.ts`

**Interfaces:**
- Consumes: `WalletTransactionRepository`, `ConfirmTopUpResult` (Task 3), `PrismaService` (patrón existente en `infrastructure/persistence/prisma.service.ts`), `isUniqueConstraintViolation` (mismo patrón que `charging-session.prisma-repository.ts`).
- Produces: `WalletTransactionPrismaRepository`.

No lleva test unitario propio (es un adapter de infraestructura real, igual que `charging-session.prisma-repository.ts` no tiene spec propio -- la cobertura de este camino es la de los casos de uso con los fakes, más verificación manual end-to-end en Task 12).

- [ ] **Step 1: Implementar**

`apps/api/src/infrastructure/persistence/repositories/wallet-transaction.prisma-repository.ts`:

```ts
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ConfirmTopUpResult, WalletTransactionRepository } from "../../../application/ports/wallet-transaction.repository";
import { PrismaService } from "../prisma.service";

function isUniqueConstraintViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

@Injectable()
export class WalletTransactionPrismaRepository implements WalletTransactionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void> {
    try {
      await this.prisma.walletTransaction.create({
        data: {
          userId: input.userId,
          amountCents: input.amountCents,
          type: "topup",
          status: "pending",
          provider: "wompi",
          providerReference: input.providerReference,
        },
      });
    } catch (err) {
      // reference duplicada (extremadamente improbable con UUID, pero
      // cubierta igual): no reintentamos silenciosamente, se propaga.
      if (isUniqueConstraintViolation(err)) throw new Error(`duplicate providerReference: ${input.providerReference}`);
      throw err;
    }
  }

  async confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const transaction = await tx.walletTransaction.findUnique({ where: { providerReference } });
        if (!transaction) return { ok: false, reason: "not_found" } as const;
        if (transaction.status !== "pending") return { ok: false, reason: "not_pending" } as const;

        await tx.walletTransaction.update({ where: { id: transaction.id }, data: { status: "confirmed" } });
        await tx.user.update({ where: { id: transaction.userId }, data: { balanceCents: { increment: transaction.amountCents } } });

        return { ok: true, userId: transaction.userId, amountCents: transaction.amountCents } as const;
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err)) return { ok: false, reason: "not_pending" };
      throw err;
    }
  }

  async markFailed(providerReference: string): Promise<void> {
    await this.prisma.walletTransaction.updateMany({ where: { providerReference, status: "pending" }, data: { status: "failed" } });
  }
}
```

- [ ] **Step 2: Verificar que compila**

Run: `pnpm --filter api build`
Expected: sin errores.

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/infrastructure/persistence/repositories/wallet-transaction.prisma-repository.ts
git commit -m "feat(infrastructure): add WalletTransactionPrismaRepository adapter"
```

---

### Task 9: Wiring de DI

**Files:**
- Create: `apps/api/src/infrastructure/payments/payments.module.ts`
- Modify: `apps/api/src/infrastructure/persistence/persistence.module.ts`
- Modify: `apps/api/src/application/application.module.ts`

**Interfaces:**
- Consumes: todo lo de Tasks 3, 5, 6, 7, 8.
- Produces: `PaymentsModule` exportando `PAYMENT_GATEWAY`; `PersistenceModule` exportando también `WALLET_TRANSACTION_REPOSITORY`; `ApplicationModule` exportando `InitiateTopUpUseCase` y `ConfirmTopUpUseCase`.

- [ ] **Step 1: Módulo de pagos**

`apps/api/src/infrastructure/payments/payments.module.ts`:

```ts
import { Module } from "@nestjs/common";
import { PAYMENT_GATEWAY } from "../../application/tokens";
import { WompiPaymentGateway } from "./wompi-payment-gateway";
import { loadWompiConfig } from "./wompi-config";

@Module({
  providers: [{ provide: PAYMENT_GATEWAY, useFactory: () => new WompiPaymentGateway(loadWompiConfig()) }],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentsModule {}
```

- [ ] **Step 2: Registrar el repositorio en `PersistenceModule`**

En `apps/api/src/infrastructure/persistence/persistence.module.ts`:

- En el `import { ... } from "../../application/tokens";` existente, agregar `WALLET_TRANSACTION_REPOSITORY` a la lista.
- Agregar el import: `import { WalletTransactionPrismaRepository } from "./repositories/wallet-transaction.prisma-repository";`
- En el array `providers`, agregar: `{ provide: WALLET_TRANSACTION_REPOSITORY, useClass: WalletTransactionPrismaRepository },`
- En el array `exports`, agregar `WALLET_TRANSACTION_REPOSITORY` a la lista.

El módulo queda así (archivo completo, para copiar/comparar):

```ts
import { Module } from "@nestjs/common";
import {
  CHARGER_REPOSITORY,
  CHARGING_SESSION_REPOSITORY,
  CLOCK,
  SITE_REPOSITORY,
  TELEMETRY_REPOSITORY,
  USER_REPOSITORY,
  WALLET_TRANSACTION_REPOSITORY,
} from "../../application/tokens";
import { PrismaModule } from "./prisma.module";
import { SitePrismaRepository } from "./repositories/site.prisma-repository";
import { UserPrismaRepository } from "./repositories/user.prisma-repository";
import { ChargerPrismaRepository } from "./repositories/charger.prisma-repository";
import { ChargingSessionPrismaRepository } from "./repositories/charging-session.prisma-repository";
import { TelemetryPrismaRepository } from "./repositories/telemetry.prisma-repository";
import { WalletTransactionPrismaRepository } from "./repositories/wallet-transaction.prisma-repository";
import { RealClock } from "../real-clock";

@Module({
  imports: [PrismaModule],
  providers: [
    { provide: SITE_REPOSITORY, useClass: SitePrismaRepository },
    { provide: USER_REPOSITORY, useClass: UserPrismaRepository },
    { provide: CHARGER_REPOSITORY, useClass: ChargerPrismaRepository },
    { provide: CHARGING_SESSION_REPOSITORY, useClass: ChargingSessionPrismaRepository },
    { provide: TELEMETRY_REPOSITORY, useClass: TelemetryPrismaRepository },
    { provide: WALLET_TRANSACTION_REPOSITORY, useClass: WalletTransactionPrismaRepository },
    { provide: CLOCK, useClass: RealClock },
  ],
  exports: [
    SITE_REPOSITORY,
    USER_REPOSITORY,
    CHARGER_REPOSITORY,
    CHARGING_SESSION_REPOSITORY,
    TELEMETRY_REPOSITORY,
    WALLET_TRANSACTION_REPOSITORY,
    CLOCK,
  ],
})
export class PersistenceModule {}
```

- [ ] **Step 3: Registrar los casos de uso en `ApplicationModule`**

En `apps/api/src/application/application.module.ts`:

- Agregar `PAYMENT_GATEWAY` y `WALLET_TRANSACTION_REPOSITORY` al import existente desde `"./tokens"`.
- Agregar `PaymentsModule` (`import { PaymentsModule } from "../infrastructure/payments/payments.module";`) al array `imports`, junto a `PersistenceModule` y `MqttGatewayModule`.
- Agregar los imports de `InitiateTopUpUseCase` y `ConfirmTopUpUseCase`.
- Agregar al array `providers`:

```ts
{
  provide: InitiateTopUpUseCase,
  useFactory: (gateway, walletRepo) => new InitiateTopUpUseCase(gateway, walletRepo, process.env.WOMPI_REDIRECT_URL ?? `${process.env.WEB_ORIGIN ?? "http://localhost:5173"}/app`),
  inject: [PAYMENT_GATEWAY, WALLET_TRANSACTION_REPOSITORY],
},
{
  provide: ConfirmTopUpUseCase,
  useFactory: (gateway, walletRepo) => new ConfirmTopUpUseCase(gateway, walletRepo),
  inject: [PAYMENT_GATEWAY, WALLET_TRANSACTION_REPOSITORY],
},
```

- Agregar `InitiateTopUpUseCase` y `ConfirmTopUpUseCase` al array `exports`.

- [ ] **Step 4: Verificar que la app arranca**

Requiere Docker/Postgres/Mosquitto arriba (`docker compose up -d`).

Run: `pnpm --filter api start:dev` (dejarlo un momento y matarlo con Ctrl+C, o `timeout 15 pnpm --filter api start:dev`)
Expected: `Nest application successfully started` sin errores de dependencias no resueltas.

- [ ] **Step 5: Correr toda la suite**

Run: `pnpm --filter api test`
Expected: PASS, todos los tests (los de Tasks 1, 5, 6, 7 incluidos).

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/infrastructure/payments/payments.module.ts apps/api/src/infrastructure/persistence/persistence.module.ts apps/api/src/application/application.module.ts
git commit -m "feat(application): wire InitiateTopUpUseCase and ConfirmTopUpUseCase"
```

---

### Task 10: HTTP — `WalletController` y raw body para el webhook

**Files:**
- Create: `apps/api/src/infrastructure/http/dto/top-up.dto.ts`
- Create: `apps/api/src/infrastructure/http/wallet.controller.ts`
- Modify: `apps/api/src/infrastructure/http/http.module.ts`
- Modify: `apps/api/src/main.ts`

**Interfaces:**
- Consumes: `InitiateTopUpUseCase`, `ConfirmTopUpUseCase` (Task 9), `SessionGuard`/`CurrentUser` (patrón existente en `me-charger.controller.ts`).

- [ ] **Step 1: DTO**

`apps/api/src/infrastructure/http/dto/top-up.dto.ts`:

```ts
import { IsInt, Max, Min } from "class-validator";

export class TopUpDto {
  @IsInt()
  @Min(500_000)
  @Max(500_000_000)
  amountCents!: number;
}
```

- [ ] **Step 2: Controller**

`apps/api/src/infrastructure/http/wallet.controller.ts`:

```ts
import { BadRequestException, Body, Controller, HttpCode, Post, Req, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { InitiateTopUpUseCase } from "../../application/use-cases/initiate-top-up.use-case";
import { ConfirmTopUpUseCase } from "../../application/use-cases/confirm-top-up.use-case";
import { SessionGuard } from "./auth/session.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";
import { TopUpDto } from "./dto/top-up.dto";

@Controller()
export class WalletController {
  constructor(
    private readonly initiateTopUp: InitiateTopUpUseCase,
    private readonly confirmTopUp: ConfirmTopUpUseCase,
  ) {}

  @Post("me/wallet/topup")
  @UseGuards(SessionGuard)
  @HttpCode(201)
  async topUp(@CurrentUser() user: AuthenticatedUser, @Body() body: TopUpDto) {
    const result = await this.initiateTopUp.execute({ userId: user.id, amountCents: body.amountCents });
    if (!result.ok) throw new BadRequestException(result.reason);
    return result.checkout;
  }

  // Sin SessionGuard: Wompi no manda cookie de sesión. La autenticidad la
  // da el checksum verificado dentro de ConfirmTopUpUseCase, no un guard.
  @Post("payments/webhooks/wompi")
  @HttpCode(200)
  async wompiWebhook(@Req() req: Request) {
    // req.body es el Buffer crudo -- ver el middleware específico de esta
    // ruta en main.ts, montado ANTES del json() global.
    const rawBody = (req.body as Buffer).toString("utf-8");
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), String(v)]));

    const result = await this.confirmTopUp.execute({ rawBody, headers });
    if (!result.ok) throw new UnauthorizedException(result.reason);
    return { received: true };
  }
}
```

- [ ] **Step 3: Registrar el controller**

En `apps/api/src/infrastructure/http/http.module.ts`, agregar `import { WalletController } from "./wallet.controller";` y agregar `WalletController` al array `controllers`.

- [ ] **Step 4: Raw body solo para la ruta del webhook, en `main.ts`**

En `apps/api/src/main.ts`, modificar el bloque de bootstrap (después de `await mountAuthHandler(app);` y antes de `express.use(json());`):

```ts
import { raw } from "express";
// ...
const express = app.getHttpAdapter().getInstance();
// El webhook de Wompi necesita el body crudo para verificar el checksum
// (ver WompiPaymentGateway.parseWebhookEvent) -- debe montarse ANTES del
// json() global para que esa ruta puntual no pase por el parser de JSON.
express.use("/payments/webhooks/wompi", raw({ type: "*/*" }));
express.use(json());
```

(El `import { raw } from "express";` se agrega junto al `import { json } from "express";` ya existente.)

- [ ] **Step 5: Verificar manualmente con curl**

Requiere `docker compose up -d`, `pnpm --filter api db:migrate && pnpm --filter api db:seed`, y `AUTH_DEV_HEADER=true pnpm --filter api start:dev` (para poder autenticar con `x-user-id` sin pasar por el login real, mismo mecanismo que usa `docs/72-conectar-central-al-broker.md`).

Run:
```bash
curl -i -XPOST http://localhost:3000/me/wallet/topup \
  -H "x-user-id: 00000000-0000-0000-0000-0000000000a1" \
  -H "Content-Type: application/json" \
  -d '{"amountCents": 500000}'
```
Expected: 201 con `{ publicKey, amountCents: 500000, currency: "COP", reference: "topup_...", signature, redirectUrl }`. Si `WOMPI_PUBLIC_KEY`/`WOMPI_INTEGRITY_SECRET` no están en `.env` todavía, `publicKey` sale vacío y `signature` es el hash de un secret vacío -- igual sirve para confirmar que el endpoint responde bien; Task 12 agrega las env vars reales.

- [ ] **Step 6: Correr toda la suite**

Run: `pnpm --filter api test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/infrastructure/http/dto/top-up.dto.ts apps/api/src/infrastructure/http/wallet.controller.ts apps/api/src/infrastructure/http/http.module.ts apps/api/src/main.ts
git commit -m "feat(http): add wallet topup endpoint and Wompi webhook"
```

---

### Task 11: Frontend — diálogo de recarga

**Files:**
- Modify: `apps/web/src/lib/api-types.ts`
- Modify: `apps/web/src/features/resident/balance-card.tsx`
- Create: `apps/web/src/hooks/use-wallet-topup.ts`
- Create: `apps/web/src/features/resident/top-up-dialog.tsx`
- Modify: `apps/web/index.html`

**Interfaces:**
- Consumes: `api` de `@/lib/api-client` (patrón de `use-charge-actions.ts`), `Dialog`/`Input`/`Label`/`Button` de `components/ui/`.
- Produces: `CheckoutParams` (tipo frontend), `useInitiateTopUp()`, `<TopUpDialog>`.

No lleva tests (el resto del frontend tampoco los tiene todavía). Verificación: manual en el navegador, Task 12.

- [ ] **Step 1: Tipo `CheckoutParams` en el frontend**

En `apps/web/src/lib/api-types.ts`, agregar al final:

```ts
export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string;
  reference: string;
  signature: string;
  redirectUrl: string;
}
```

- [ ] **Step 2: Cargar el script de Wompi**

En `apps/web/index.html`, agregar dentro de `<head>` (junto a los demás `<script>`/`<link>` existentes, si los hay -- si no, antes de `</head>`):

```html
<script src="https://checkout.wompi.co/widget.js"></script>
```

- [ ] **Step 3: Hook de la mutación**

`apps/web/src/hooks/use-wallet-topup.ts`:

```ts
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { CheckoutParams } from "@/lib/api-types";

export function useInitiateTopUp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (amountCents: number) => api.post<CheckoutParams>("/me/wallet/topup", { amountCents }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resident-summary"] }),
  });
}
```

(`onSuccess` invalida el resumen igual -- si el pago se confirma rápido por el webhook, el próximo refetch programado ya trae el saldo nuevo; no depende de esto para funcionar, es solo para no dejar una respuesta obsoleta cacheada más de lo necesario.)

- [ ] **Step 4: Diálogo de recarga**

`apps/web/src/features/resident/top-up-dialog.tsx`:

```tsx
import { useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useInitiateTopUp } from "@/hooks/use-wallet-topup";

declare global {
  interface Window {
    WidgetCheckout: new (config: {
      currency: string;
      amountInCents: number;
      reference: string;
      publicKey: string;
      signature: { integrity: string };
      redirectUrl: string;
    }) => { open: (callback: (result: { transaction: { status: string } }) => void) => void };
  }
}

const MIN_AMOUNT_COP = 5_000;
const MAX_AMOUNT_COP = 5_000_000;

export function TopUpDialog() {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(MIN_AMOUNT_COP));
  const initiateTopUp = useInitiateTopUp();

  async function handleConfirm() {
    const amountCents = Math.round(Number(amount) * 100);
    if (!Number.isFinite(amountCents) || amountCents < MIN_AMOUNT_COP * 100 || amountCents > MAX_AMOUNT_COP * 100) {
      toast.error(`El monto debe estar entre $${MIN_AMOUNT_COP.toLocaleString("es-CO")} y $${MAX_AMOUNT_COP.toLocaleString("es-CO")}.`);
      return;
    }

    const checkout = await initiateTopUp.mutateAsync(amountCents);
    setOpen(false);

    const widget = new window.WidgetCheckout({
      currency: checkout.currency,
      amountInCents: checkout.amountCents,
      reference: checkout.reference,
      publicKey: checkout.publicKey,
      signature: { integrity: checkout.signature },
      redirectUrl: checkout.redirectUrl,
    });
    widget.open((result) => {
      if (result.transaction.status === "APPROVED") {
        toast.success("Pago recibido. Tu saldo se actualizará en unos segundos.");
      } else {
        toast.error("El pago no se completó.");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Wallet className="size-4" />
          Recargar saldo
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Recargar saldo</DialogTitle>
          <DialogDescription>Se abrirá el checkout seguro de Wompi para completar el pago.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="amount">Monto (COP)</Label>
          <Input id="amount" type="number" min={MIN_AMOUNT_COP} max={MAX_AMOUNT_COP} step={1000} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <DialogFooter>
          <Button onClick={handleConfirm} disabled={initiateTopUp.isPending}>
            {initiateTopUp.isPending && <Loader2 className="size-4 animate-spin" />}
            Continuar al pago
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
```

- [ ] **Step 5: Botón en `BalanceCard`**

En `apps/web/src/features/resident/balance-card.tsx`, agregar el import `import { TopUpDialog } from "./top-up-dialog";` y dentro de `<CardContent>`, debajo del bloque de tarifa existente (o al lado, ajustando el layout a `flex-col gap-3` si hace falta), agregar `<TopUpDialog />`.

- [ ] **Step 6: Verificar que compila**

Run: `pnpm --filter web build`
Expected: sin errores de TypeScript ni de Vite.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/lib/api-types.ts apps/web/src/features/resident/balance-card.tsx apps/web/src/hooks/use-wallet-topup.ts apps/web/src/features/resident/top-up-dialog.tsx apps/web/index.html
git commit -m "feat(web): add wallet top-up dialog with Wompi widget"
```

---

### Task 12: Configuración, docs y verificación end-to-end

**Files:**
- Modify: `apps/api/.env.example`
- Modify: `apps/api/.env`
- Modify: `docs/33-pagos-wompi.md`

- [ ] **Step 1: Agregar las env vars de ejemplo**

Al final de `apps/api/.env.example`, agregar:

```
# Wompi -- Widget/Checkout Web (docs/33-pagos-wompi.md). Llaves de sandbox
# se obtienen sin aprobación de negocio en el dashboard de comercios de
# Wompi; las de producción sí requieren aprobación KYC del comercio.
WOMPI_PUBLIC_KEY=""
WOMPI_INTEGRITY_SECRET=""
WOMPI_EVENTS_SECRET=""
# A dónde redirige Wompi tras el pago -- por defecto vuelve al dashboard del residente.
WOMPI_REDIRECT_URL=""
```

- [ ] **Step 2: Pedir las llaves reales al usuario y ponerlas en `.env`**

Este paso es manual, fuera de lo que un agente puede automatizar: el usuario debe crear una cuenta en el dashboard de comercios de Wompi, tomar las llaves de **sandbox** (`pub_test_...`, `test_integrity_...`, `test_events_...`) y pegarlas en `apps/api/.env` (no en `.env.example`, que es el que se versiona).

- [ ] **Step 3: Verificación end-to-end manual**

Con `docker compose up -d`, `pnpm --filter api db:migrate && pnpm --filter api db:seed`, `pnpm --filter api start:dev` (con las llaves de sandbox ya en `.env`) y `pnpm --filter web dev`:

1. Login como `residente@test.local` (código OTP en el log de la API, ver `docs/74-instrucciones-arduino-central.md` si hace falta recordar el flujo de login de prueba).
2. En el dashboard, clic en "Recargar saldo", poner un monto, "Continuar al pago".
3. Se abre el widget de Wompi -- completar con una tarjeta de prueba de sandbox (ver [Test Data for Sandbox](https://docs.wompi.co/en/docs/colombia/datos-de-prueba-en-sandbox/) de Wompi para los números de tarjeta que simulan aprobado/rechazado).
4. Confirmar en los logs de la API que llegó `POST /payments/webhooks/wompi` y respondió 200.
5. Refrescar el dashboard (o esperar el refetch automático) y confirmar que el saldo subió por el monto recargado.

- [ ] **Step 4: Actualizar `docs/33-pagos-wompi.md`**

Reemplazar la primera línea del archivo (`# Pagos — WOMPI (diseño para fase posterior)`) por `# Pagos — WOMPI` y agregar, al final del archivo, una sección:

```markdown
## Estado de la implementación

Implementado end-to-end (`InitiateTopUpUseCase`, `ConfirmTopUpUseCase`, `WompiPaymentGateway`, `WalletController`, diálogo de recarga en la PWA) — ver el diseño completo en [`docs/superpowers/specs/2026-09-07-wallet-topup-payments-design.md`](./superpowers/specs/2026-09-07-wallet-topup-payments-design.md). Corriendo contra el ambiente Sandbox de Wompi por defecto; pasar a producción es solo cambiar `WOMPI_PUBLIC_KEY`/`WOMPI_INTEGRITY_SECRET`/`WOMPI_EVENTS_SECRET` por las llaves `_prod_` una vez el comercio esté aprobado por Wompi.
```

- [ ] **Step 5: Commit**

```bash
git add apps/api/.env.example docs/33-pagos-wompi.md
git commit -m "docs: mark wallet top-up as implemented, document Wompi env vars"
```

(`.env` no se commitea — está en `.gitignore`.)
