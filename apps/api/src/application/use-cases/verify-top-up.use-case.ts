import { Logger } from "@nestjs/common";
import { PaymentGatewayPort } from "../ports/payment-gateway.port";
import { TopUpStatus, WalletTransactionRepository } from "../ports/wallet-transaction.repository";

export interface VerifyTopUpInput {
  userId: string;
  transactionId: string;
}

export type VerifyTopUpResult = { ok: true; status: TopUpStatus } | { ok: false; reason: "transaction_not_found" };

/**
 * Conciliación bajo demanda: complementa al webhook (ConfirmTopUpUseCase)
 * para cuando este no llega o se demora -- p.ej. en desarrollo local, donde
 * Wompi no alcanza localhost. La fuente de verdad sigue siendo Wompi: el
 * estado se consulta server-to-server, nunca se confía en lo que diga el
 * cliente más allá del id de la transacción.
 */
export class VerifyTopUpUseCase {
  private readonly logger = new Logger(VerifyTopUpUseCase.name);

  constructor(
    private readonly gateway: PaymentGatewayPort,
    private readonly walletRepo: WalletTransactionRepository,
  ) {}

  async execute(input: VerifyTopUpInput): Promise<VerifyTopUpResult> {
    const transaction = await this.gateway.fetchTransaction(input.transactionId);
    if (!transaction) return { ok: false, reason: "transaction_not_found" };

    const topUp = await this.walletRepo.findTopUp(transaction.reference);
    // Mismo error para "no existe" y "es de otro usuario": no se filtra la
    // existencia de recargas ajenas.
    if (!topUp || topUp.userId !== input.userId) return { ok: false, reason: "transaction_not_found" };

    if (topUp.status !== "pending") return { ok: true, status: topUp.status };

    if (transaction.amountCents !== topUp.amountCents) {
      this.logger.warn(`Top-up ${transaction.reference}: Wompi amount ${transaction.amountCents} != expected ${topUp.amountCents}`);
      await this.walletRepo.markFailed(transaction.reference);
      return { ok: true, status: "failed" };
    }

    if (transaction.status === "approved") {
      await this.walletRepo.confirmTopUp(transaction.reference);
      return { ok: true, status: "confirmed" };
    }
    if (transaction.status === "pending") return { ok: true, status: "pending" };

    await this.walletRepo.markFailed(transaction.reference);
    return { ok: true, status: "failed" };
  }
}
