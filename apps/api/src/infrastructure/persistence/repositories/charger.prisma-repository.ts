import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  ChargerDeviceRecord,
  ChargerInventoryPatch,
  ChargerPatch,
  ChargerRecord,
  ChargerRepository,
  CreateChargerInput,
  CreateChargerResult,
} from "../../../application/ports/charger.repository";
import { PrismaService } from "../prisma.service";

function isRecordNotFound(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025";
}

function isUniqueConstraintViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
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

  async create(input: CreateChargerInput): Promise<CreateChargerResult> {
    try {
      const charger = await this.prisma.charger.create({
        data: { siteId: input.siteId, chargerId: input.chargerId, maxCurrentMa: input.maxCurrentMa, userId: input.userId ?? null },
      });
      return { ok: true, charger };
    } catch (err) {
      if (isUniqueConstraintViolation(err)) return { ok: false, reason: "already_exists" };
      throw err;
    }
  }

  async findDevicesBySite(siteId: string): Promise<ChargerDeviceRecord[]> {
    return this.prisma.charger.findMany({ where: { siteId }, orderBy: { chargerId: "asc" } });
  }

  async updateInventory(siteId: string, chargerId: number, patch: ChargerInventoryPatch): Promise<boolean> {
    // updateMany en vez de update: no lanza P2025 si el cargador no está
    // registrado, y el inventario llega para cargadores que quizás nadie dio de alta.
    const { count } = await this.prisma.charger.updateMany({ where: { siteId, chargerId }, data: patch });
    return count > 0;
  }
}
