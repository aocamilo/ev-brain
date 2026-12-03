import { FirmwareTarget } from "../../domain/firmware/firmware-release";

export interface FirmwareReleaseRecord {
  id: string;
  target: FirmwareTarget;
  version: string;
  sha256: string;
  sizeBytes: number;
  storagePath: string;
  notes: string | null;
  /** Chip para el que se compiló (esp32, esp32s3, ...), leído del encabezado de la imagen. */
  chip: string;
  createdAt: Date;
}

export interface CreateFirmwareReleaseInput {
  target: FirmwareTarget;
  version: string;
  sha256: string;
  sizeBytes: number;
  storagePath: string;
  notes: string | null;
  chip: string;
}

export type CreateFirmwareReleaseResult =
  | { ok: true; release: FirmwareReleaseRecord }
  | { ok: false; reason: "already_exists" };

export interface FirmwareReleaseRepository {
  create(input: CreateFirmwareReleaseInput): Promise<CreateFirmwareReleaseResult>;
  findById(id: string): Promise<FirmwareReleaseRecord | null>;
  findByTargetVersionAndChip(target: FirmwareTarget, version: string, chip: string): Promise<FirmwareReleaseRecord | null>;
  /** Más recientes primero. */
  findAll(): Promise<FirmwareReleaseRecord[]>;
}
