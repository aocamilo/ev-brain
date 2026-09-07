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
