import { Logger } from "@nestjs/common";
import { PaymentGatewayPort } from "../ports/payment-gateway.port";
import { WalletTransactionRepository } from "../ports/wallet-transaction.repository";

export interface ConfirmTopUpInput {
  rawBody: string;
  headers: Record<string, string>;
}

export type ConfirmTopUpOutcome = { ok: true } | { ok: false; reason: "invalid_signature" };

/**
 * Invocado por el controller del webhook de Wompi. Responde { ok: true }
 * tanto si el pago fue aprobado como rechazado -- Wompi no debe reintentar
 * en ninguno de los dos casos, solo cuando la firma no es válida o hay un
 * error nuestro (ese caso no lo cubre este método: si algo lanza, el
 * controller debe dejarlo propagar para responder 5xx y que Wompi reintente).
 */
export class ConfirmTopUpUseCase {
  private readonly logger = new Logger(ConfirmTopUpUseCase.name);

  constructor(
    private readonly gateway: PaymentGatewayPort,
    private readonly walletRepo: WalletTransactionRepository,
  ) {}

  async execute(input: ConfirmTopUpInput): Promise<ConfirmTopUpOutcome> {
    const event = this.gateway.parseWebhookEvent(input.rawBody, input.headers);
    if (!event) {
      this.logger.warn("Rejected Wompi webhook: invalid or unparseable checksum");
      return { ok: false, reason: "invalid_signature" };
    }

    if (event.status === "approved") {
      // confirmTopUp ya es idempotente (Task 3/8): una reference que no está
      // "pending" (porque ya se confirmó o falló antes) es un no-op seguro.
      await this.walletRepo.confirmTopUp(event.reference);
      return { ok: true };
    }

    if (event.status === "pending") {
      // Pago aún no resuelto (p.ej. PSE esperando confirmación del banco).
      // No marcamos failed -- Wompi enviará un evento posterior (approved,
      // declined o voided) cuando el pago se resuelva.
      return { ok: true };
    }

    await this.walletRepo.markFailed(event.reference);
    return { ok: true };
  }
}
