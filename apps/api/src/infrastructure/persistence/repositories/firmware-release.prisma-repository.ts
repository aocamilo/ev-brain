import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  CreateFirmwareReleaseInput,
  CreateFirmwareReleaseResult,
  FirmwareReleaseRecord,
  FirmwareReleaseRepository,
} from "../../../application/ports/firmware-release.repository";
import { FirmwareTarget } from "../../../domain/firmware/firmware-release";
import { PrismaService } from "../prisma.service";

function isUniqueConstraintViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}

@Injectable()
export class FirmwareReleasePrismaRepository implements FirmwareReleaseRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateFirmwareReleaseInput): Promise<CreateFirmwareReleaseResult> {
    try {
      const release = await this.prisma.firmwareRelease.create({ data: input });
      return { ok: true, release };
    } catch (err) {
      if (isUniqueConstraintViolation(err)) return { ok: false, reason: "already_exists" };
      throw err;
    }
  }

  async findById(id: string): Promise<FirmwareReleaseRecord | null> {
    return this.prisma.firmwareRelease.findUnique({ where: { id } });
  }

  async findByTargetVersionAndChip(target: FirmwareTarget, version: string, chip: string): Promise<FirmwareReleaseRecord | null> {
    return this.prisma.firmwareRelease.findUnique({ where: { target_version_chip: { target, version, chip } } });
  }

  async findAll(): Promise<FirmwareReleaseRecord[]> {
    return this.prisma.firmwareRelease.findMany({ orderBy: { createdAt: "desc" } });
  }
}
