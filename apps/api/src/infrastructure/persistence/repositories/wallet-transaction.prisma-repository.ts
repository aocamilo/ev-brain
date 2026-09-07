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
