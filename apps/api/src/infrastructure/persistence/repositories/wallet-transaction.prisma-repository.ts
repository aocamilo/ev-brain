import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ConfirmTopUpResult, TopUpRecord, TopUpStatus, WalletTransactionRepository } from "../../../application/ports/wallet-transaction.repository";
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

  async findTopUp(providerReference: string): Promise<TopUpRecord | null> {
    const row = await this.prisma.walletTransaction.findUnique({ where: { providerReference } });
    if (!row || row.type !== "topup") return null;
    return { userId: row.userId, amountCents: row.amountCents, status: row.status as TopUpStatus };
  }

  async confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult> {
    return await this.prisma.$transaction(async (tx) => {
      // La condición status: "pending" en el WHERE es la guarda de
      // atomicidad real: bajo dos entregas concurrentes del webhook solo
      // una de ellas puede ganar esta actualización (count === 1), sin
      // ventana de check-then-act entre un findUnique y el update.
      const claimed = await tx.walletTransaction.updateMany({
        where: { providerReference, status: "pending" },
        data: { status: "confirmed" },
      });
      if (claimed.count === 0) {
        const exists = await tx.walletTransaction.findUnique({ where: { providerReference } });
        return exists ? ({ ok: false, reason: "not_pending" } as const) : ({ ok: false, reason: "not_found" } as const);
      }

      const row = await tx.walletTransaction.findUniqueOrThrow({ where: { providerReference } });
      await tx.user.update({ where: { id: row.userId }, data: { balanceCents: { increment: row.amountCents } } });

      return { ok: true, userId: row.userId, amountCents: row.amountCents } as const;
    });
  }

  async markFailed(providerReference: string): Promise<void> {
    await this.prisma.walletTransaction.updateMany({ where: { providerReference, status: "pending" }, data: { status: "failed" } });
  }
}
