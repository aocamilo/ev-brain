import { FirmwareReleaseRecord, FirmwareReleaseRepository } from "../ports/firmware-release.repository";

/** Lo que ve el admin: sin storagePath (detalle interno del almacenamiento). */
export type FirmwareReleaseView = Omit<FirmwareReleaseRecord, "storagePath">;

export class ListFirmwareReleasesUseCase {
  constructor(private readonly releaseRepo: FirmwareReleaseRepository) {}

  async execute(): Promise<FirmwareReleaseView[]> {
    const releases = await this.releaseRepo.findAll();
    return releases.map(({ storagePath: _storagePath, ...view }) => view);
  }
}
