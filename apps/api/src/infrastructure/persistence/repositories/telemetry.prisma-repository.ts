import { Injectable } from "@nestjs/common";
import { LatestTelemetry, TelemetryReading, TelemetryRepository } from "../../../application/ports/telemetry.repository";
import { PrismaService } from "../prisma.service";

@Injectable()
export class TelemetryPrismaRepository implements TelemetryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async recordBatch(siteId: string, recordedAt: Date, readings: TelemetryReading[]): Promise<void> {
    if (readings.length === 0) return;
    await this.prisma.telemetrySample.createMany({
      data: readings.map((r) => ({
        siteId,
        chargerId: r.chargerId,
        currentMa: r.currentMa,
        energyWhDelta: r.energyWhDelta,
        recordedAt,
      })),
    });
  }

  async findLatestForCharger(siteId: string, chargerId: number, sinceMs: number): Promise<LatestTelemetry | null> {
    const cutoff = new Date(Date.now() - sinceMs);
    // Respeta el índice (siteId, chargerId, recordedAt): sin DISTINCT ON
    // crudo, sin escanear la tabla entera.
    const sample = await this.prisma.telemetrySample.findFirst({
      where: { siteId, chargerId, recordedAt: { gte: cutoff } },
      orderBy: { recordedAt: "desc" },
    });
    return sample ? { currentMa: sample.currentMa, recordedAt: sample.recordedAt } : null;
  }

  async sumEnergySince(siteId: string, chargerId: number, since: Date): Promise<number> {
    const result = await this.prisma.telemetrySample.aggregate({
      where: { siteId, chargerId, recordedAt: { gte: since } },
      _sum: { energyWhDelta: true },
    });
    return result._sum.energyWhDelta ?? 0;
  }
}
