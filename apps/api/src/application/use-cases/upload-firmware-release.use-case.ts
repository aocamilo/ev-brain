import { createHash } from "crypto";
import {
  detectEspChip,
  FirmwareImageRejection,
  isFirmwareTarget,
  isValidFirmwareVersion,
  validateFirmwareImage,
} from "../../domain/firmware/firmware-release";
import { FirmwareReleaseRecord, FirmwareReleaseRepository } from "../ports/firmware-release.repository";
import { FirmwareStoragePort } from "../ports/firmware-storage.port";

export interface UploadFirmwareReleaseInput {
  target: string;
  version: string;
  notes?: string | null;
  bytes: Uint8Array;
}

export type UploadFirmwareReleaseResult =
  | { ok: true; release: FirmwareReleaseRecord }
  | { ok: false; reason: "invalid_target" | "invalid_version" | "already_exists" | FirmwareImageRejection };

export class UploadFirmwareReleaseUseCase {
  constructor(
    private readonly releaseRepo: FirmwareReleaseRepository,
    private readonly storage: FirmwareStoragePort,
  ) {}

  async execute(input: UploadFirmwareReleaseInput): Promise<UploadFirmwareReleaseResult> {
    if (!isFirmwareTarget(input.target)) return { ok: false, reason: "invalid_target" };
    if (!isValidFirmwareVersion(input.version)) return { ok: false, reason: "invalid_version" };

    const rejection = validateFirmwareImage(input.bytes);
    if (rejection) return { ok: false, reason: rejection };

    const chip = detectEspChip(input.bytes);
    // Chequeo previo para no escribir a disco un binario que la unique
    // (target, version, chip) igual va a rechazar.
    if (await this.releaseRepo.findByTargetVersionAndChip(input.target, input.version, chip)) {
      return { ok: false, reason: "already_exists" };
    }

    // El sha256 lo calcula SIEMPRE el servidor: es lo que la central
    // verifica antes de aplicar la imagen, no se le cree al cliente.
    const sha256 = createHash("sha256").update(input.bytes).digest("hex");
    const storagePath = await this.storage.save(`${input.target}/${input.version}-${chip}-${sha256.slice(0, 12)}.bin`, input.bytes);

    const result = await this.releaseRepo.create({
      target: input.target,
      version: input.version,
      sha256,
      sizeBytes: input.bytes.length,
      storagePath,
      notes: input.notes?.trim() ? input.notes.trim() : null,
      chip,
    });
    if (!result.ok) {
      // Carrera con otra subida de la misma versión: no dejar el archivo huérfano.
      await this.storage.remove(storagePath);
      return result;
    }
    return result;
  }
}
