import { Injectable } from "@nestjs/common";
import {
  CreateOtaDeploymentsInput,
  OtaDeploymentRecord,
  OtaDeploymentRepository,
  OtaDeploymentWithRelease,
  OtaStatePatch,
} from "../../../application/ports/ota-deployment.repository";
import { PrismaService } from "../prisma.service";

@Injectable()
export class OtaDeploymentPrismaRepository implements OtaDeploymentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createBatch(input: CreateOtaDeploymentsInput): Promise<OtaDeploymentRecord[]> {
    // otaId = id de la primera fila: se inserta con 0, se corrige con su
    // propio id y el resto del lote nace con ese valor -- todo en una
    // transacción, así nunca se observa una fila con otaId 0.
    return this.prisma.$transaction(async (tx) => {
      const [firstChargerId, ...rest] = input.chargerIds;
      const base = { siteId: input.siteId, releaseId: input.releaseId, target: input.target };
      const first = await tx.otaDeployment.create({ data: { ...base, chargerId: firstChargerId, otaId: 0 } });
      const firstFixed = await tx.otaDeployment.update({ where: { id: first.id }, data: { otaId: first.id } });
      const others: OtaDeploymentRecord[] = [];
      for (const chargerId of rest) {
        others.push(await tx.otaDeployment.create({ data: { ...base, chargerId, otaId: first.id } }));
      }
      return [firstFixed, ...others];
    });
  }

  async findByOtaId(otaId: number): Promise<OtaDeploymentRecord[]> {
    return this.prisma.otaDeployment.findMany({ where: { otaId }, orderBy: { id: "asc" } });
  }

  async updateState(id: number, patch: OtaStatePatch): Promise<void> {
    await this.prisma.otaDeployment.update({ where: { id }, data: patch });
  }

  async listBySite(siteId: string, limit: number): Promise<OtaDeploymentWithRelease[]> {
    const rows = await this.prisma.otaDeployment.findMany({
      where: { siteId },
      orderBy: { id: "desc" },
      take: limit,
      include: { release: { select: { version: true } } },
    });
    return rows.map(({ release, ...row }) => ({ ...row, releaseVersion: release.version }));
  }
}
