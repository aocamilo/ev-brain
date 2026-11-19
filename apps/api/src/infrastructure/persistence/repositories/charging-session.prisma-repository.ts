import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  ChargingSessionRecord,
  ChargingSessionRepository,
  ClosedSessionRecord,
  CreateOpenSessionResult,
  OpenSessionInput,
  SettleInput,
  SettleResult,
} from "../../../application/ports/charging-session.repository";
import { PrismaService } from "../prisma.service";

function openKeyFor(siteId: string, chargerId: number): string {
  return `${siteId}:${chargerId}`;
}

function isUniqueConstraintViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

@Injectable()
export class ChargingSessionPrismaRepository implements ChargingSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createOpen(input: OpenSessionInput): Promise<CreateOpenSessionResult> {
    try {
      const session = await this.prisma.chargingSession.create({
        data: {
          siteId: input.siteId,
          chargerRefId: input.chargerRefId,
          chargerId: input.chargerId,
          userId: input.userId,
          grantedCurrentMa: input.grantedCurrentMa,
          grantedQuotaWh: input.grantedQuotaWh,
          openKey: openKeyFor(input.siteId, input.chargerId),
        },
      });
      return { ok: true, session: toRecord(session) };
    } catch (err) {
      // openKey único: ya hay una sesión abierta para este cargador — no
      // volver a autorizar ni renovar cuota por accidente.
      if (isUniqueConstraintViolation(err)) {
        return { ok: false, reason: "already_open" };
      }
      throw err;
    }
  }

  async findOpenByKey(siteId: string, chargerId: number): Promise<ChargingSessionRecord | null> {
    const session = await this.prisma.chargingSession.findUnique({
      where: { openKey: openKeyFor(siteId, chargerId) },
    });
    return session ? toRecord(session) : null;
  }

  async findOpenByUser(userId: string): Promise<ChargingSessionRecord | null> {
    const session = await this.prisma.chargingSession.findFirst({
      where: { userId, openKey: { not: null } },
    });
    return session ? toRecord(session) : null;
  }

  async listByUser(
    userId: string,
    limit: number,
    offset: number,
  ): Promise<{ items: ClosedSessionRecord[]; total: number }> {
    const where = { userId, endedAt: { not: null } };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.chargingSession.findMany({
        where,
        orderBy: { startedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      this.prisma.chargingSession.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        startedAt: r.startedAt,
        endedAt: r.endedAt as Date,
        totalEnergyWh: r.totalEnergyWh,
        costCents: r.costCents,
        endReason: r.endReason,
      })),
      total,
    };
  }

  async settleAndClose(input: SettleInput): Promise<SettleResult> {
    const openKey = openKeyFor(input.siteId, input.chargerId);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const session = await tx.chargingSession.findUnique({ where: { openKey } });
        // Ninguna sesión abierta con esa clave: evento huérfano o
        // reentrega QoS 1 de un evento ya liquidado -- indistinguibles
        // acá, se tratan igual (no es un error).
        if (!session) {
          return { ok: false, reason: "no_open_session" } as const;
        }

        await tx.chargingSession.update({
          where: { id: session.id },
          data: {
            endedAt: input.endedAt,
            totalEnergyWh: input.totalEnergyWh,
            costCents: input.costCents,
            endReason: input.endReason,
            openKey: null,
            ...(input.centralSessionId ? { centralSessionId: input.centralSessionId } : {}),
          },
        });
        await tx.user.update({
          where: { id: session.userId },
          data: { balanceCents: { decrement: input.costCents } },
        });
        // sessionId único en WalletTransaction: segunda red de seguridad
        // anti doble-cobro si dos liquidaciones concurrentes llegaran a
        // encontrar la misma sesión abierta antes de que cualquiera
        // comitee.
        await tx.walletTransaction.create({
          data: {
            userId: session.userId,
            amountCents: -input.costCents,
            type: "charge_session",
            sessionId: session.id,
          },
        });

        return { ok: true, sessionId: session.id } as const;
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err)) {
        return { ok: false, reason: "no_open_session" };
      }
      throw err;
    }
  }

  async bindCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<void> {
    await this.prisma.chargingSession.updateMany({
      where: { openKey: openKeyFor(siteId, chargerId), centralSessionId: null },
      data: { centralSessionId },
    });
  }

  async existsClosedWithCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<boolean> {
    const count = await this.prisma.chargingSession.count({
      where: { siteId, chargerId, centralSessionId, endedAt: { not: null } },
    });
    return count > 0;
  }

  async sumEnergyByChargerForSite(siteId: string): Promise<Record<number, number>> {
    const groups = await this.prisma.chargingSession.groupBy({
      by: ["chargerId"],
      where: { siteId, endedAt: { not: null } },
      _sum: { totalEnergyWh: true },
    });

    const totals: Record<number, number> = {};
    for (const group of groups) {
      totals[group.chargerId] = group._sum.totalEnergyWh ?? 0;
    }
    return totals;
  }
}

function toRecord(session: {
  id: string;
  siteId: string;
  chargerId: number;
  userId: string;
  startedAt: Date;
  grantedCurrentMa: number;
  grantedQuotaWh: number;
  centralSessionId: string | null;
}): ChargingSessionRecord {
  return {
    id: session.id,
    siteId: session.siteId,
    chargerId: session.chargerId,
    userId: session.userId,
    startedAt: session.startedAt,
    grantedCurrentMa: session.grantedCurrentMa,
    grantedQuotaWh: session.grantedQuotaWh,
    centralSessionId: session.centralSessionId,
  };
}
