import { FirmwareReleaseRecord, FirmwareReleaseRepository } from "../ports/firmware-release.repository";
import { FirmwareStoragePort } from "../ports/firmware-storage.port";
import { FirmwareUrlSignerPort } from "../ports/firmware-url-signer.port";
import { ClockPort } from "../ports/clock.port";

export interface FirmwareDownloadRequest {
  releaseId: string;
  exp: number;
  sig: string;
}

export type GetFirmwareDownloadResult =
  | { ok: true; release: FirmwareReleaseRecord; stream: NodeJS.ReadableStream }
  | { ok: false; reason: "invalid_signature" | "expired" | "not_found" };

/** Descarga pública del binario: la única autorización es el link firmado (ver StartOtaDeploymentUseCase). */
export class GetFirmwareDownloadUseCase {
  constructor(
    private readonly releaseRepo: FirmwareReleaseRepository,
    private readonly storage: FirmwareStoragePort,
    private readonly urlSigner: FirmwareUrlSignerPort,
    private readonly clock: ClockPort,
  ) {}

  async execute(request: FirmwareDownloadRequest): Promise<GetFirmwareDownloadResult> {
    // La firma se valida ANTES de tocar la base: un link inválido no debe
    // poder usarse para sondear qué releaseIds existen.
    if (!Number.isInteger(request.exp) || typeof request.sig !== "string" || request.sig.length === 0) {
      return { ok: false, reason: "invalid_signature" };
    }
    const verdict = this.urlSigner.verify(request.releaseId, request.exp, request.sig, this.clock.now());
    if (verdict !== "ok") return { ok: false, reason: verdict };

    const release = await this.releaseRepo.findById(request.releaseId);
    if (!release) return { ok: false, reason: "not_found" };

    const stream = await this.storage.openReadStream(release.storagePath);
    if (!stream) return { ok: false, reason: "not_found" };

    return { ok: true, release, stream };
  }
}
