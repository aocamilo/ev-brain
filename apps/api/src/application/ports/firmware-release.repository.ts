import { FirmwareTarget } from "../../domain/firmware/firmware-release";

export interface FirmwareReleaseRecord {
  id: string;
  target: FirmwareTarget;
  version: string;
  sha256: string;
  sizeBytes: number;
  storagePath: string;
  notes: string | null;
  createdAt: Date;
}

export interface CreateFirmwareReleaseInput {
  target: FirmwareTarget;
  version: string;
  sha256: string;
  sizeBytes: number;
  storagePath: string;
  notes: string | null;
}

export type CreateFirmwareReleaseResult =
  | { ok: true; release: FirmwareReleaseRecord }
  | { ok: false; reason: "already_exists" };

export interface FirmwareReleaseRepository {
  create(input: CreateFirmwareReleaseInput): Promise<CreateFirmwareReleaseResult>;
  findById(id: string): Promise<FirmwareReleaseRecord | null>;
  findByTargetAndVersion(target: FirmwareTarget, version: string): Promise<FirmwareReleaseRecord | null>;
  /** Más recientes primero. */
  findAll(): Promise<FirmwareReleaseRecord[]>;
}
