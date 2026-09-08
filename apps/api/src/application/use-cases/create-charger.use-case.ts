import { ChargerRecord, ChargerRepository } from "../ports/charger.repository";

export interface CreateChargerInput {
  chargerId: number;
  maxCurrentMa: number;
  userId?: string | null;
}

export type CreateChargerResult =
  | { ok: true; charger: ChargerRecord }
  | { ok: false; reason: "invalid_charger_id" | "invalid_max_current" | "already_exists" };

export class CreateChargerUseCase {
  constructor(private readonly chargerRepo: ChargerRepository) {}

  async execute(siteId: string, input: CreateChargerInput): Promise<CreateChargerResult> {
    if (!Number.isInteger(input.chargerId) || input.chargerId <= 0) {
      return { ok: false, reason: "invalid_charger_id" };
    }
    if (!Number.isInteger(input.maxCurrentMa) || input.maxCurrentMa <= 0) {
      return { ok: false, reason: "invalid_max_current" };
    }

    return this.chargerRepo.create({ siteId, chargerId: input.chargerId, maxCurrentMa: input.maxCurrentMa, userId: input.userId });
  }
}
