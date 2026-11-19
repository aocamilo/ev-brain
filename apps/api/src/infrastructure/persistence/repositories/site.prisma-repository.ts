import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { SiteConfigPatch, SiteRecord, SiteRepository } from "../../../application/ports/site.repository";
import { PrismaService } from "../prisma.service";

function isRecordNotFound(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025";
}

@Injectable()
export class SitePrismaRepository implements SiteRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(siteId: string): Promise<SiteRecord | null> {
    return this.prisma.site.findUnique({ where: { id: siteId } });
  }

  async findByMqttSiteId(mqttSiteId: string): Promise<SiteRecord | null> {
    return this.prisma.site.findUnique({ where: { mqttSiteId } });
  }

  async findAll(): Promise<SiteRecord[]> {
    return this.prisma.site.findMany();
  }

  async updateCentralStatus(siteId: string, status: string, lastSeenAt: Date): Promise<void> {
    await this.prisma.site.update({
      where: { id: siteId },
      data: { centralStatus: status, centralLastSeenAt: lastSeenAt },
    });
  }

  async updateConfig(siteId: string, patch: SiteConfigPatch): Promise<SiteRecord | null> {
    try {
      return await this.prisma.site.update({ where: { id: siteId }, data: patch });
    } catch (err) {
      if (isRecordNotFound(err)) return null;
      throw err;
    }
  }

  async updateCentralFwVersion(siteId: string, fwVersion: string): Promise<void> {
    await this.prisma.site.update({ where: { id: siteId }, data: { centralFwVersion: fwVersion } });
  }
}
