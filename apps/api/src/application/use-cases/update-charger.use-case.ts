import { ChargerPatch, ChargerRecord, ChargerRepository } from "../ports/charger.repository";

export type UpdateChargerResult = { ok: true; charger: ChargerRecord } | { ok: false; reason: "not_found" };

export class UpdateChargerUseCase {
  constructor(private readonly chargerRepo: ChargerRepository) {}

  async execute(siteId: string, chargerId: number, patch: ChargerPatch): Promise<UpdateChargerResult> {
    const charger = await this.chargerRepo.update(siteId, chargerId, patch);
    if (!charger) return { ok: false, reason: "not_found" };
    return { ok: true, charger };
  }
}
