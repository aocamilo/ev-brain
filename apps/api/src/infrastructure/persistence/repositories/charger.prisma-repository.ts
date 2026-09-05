import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { ChargerPatch, ChargerRecord, ChargerRepository } from "../../../application/ports/charger.repository";
import { PrismaService } from "../prisma.service";

function isRecordNotFound(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025";
}

@Injectable()
export class ChargerPrismaRepository implements ChargerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findBySiteAndChargerId(siteId: string, chargerId: number): Promise<ChargerRecord | null> {
    return this.prisma.charger.findUnique({ where: { siteId_chargerId: { siteId, chargerId } } });
  }

  async findByUserId(userId: string): Promise<ChargerRecord | null> {
    return this.prisma.charger.findFirst({ where: { userId } });
  }

  async findAllBySite(siteId: string): Promise<ChargerRecord[]> {
    return this.prisma.charger.findMany({ where: { siteId }, orderBy: { chargerId: "asc" } });
  }

  async update(siteId: string, chargerId: number, patch: ChargerPatch): Promise<ChargerRecord | null> {
    try {
      return await this.prisma.charger.update({ where: { siteId_chargerId: { siteId, chargerId } }, data: patch });
    } catch (err) {
      if (isRecordNotFound(err)) return null;
      throw err;
    }
  }
}
