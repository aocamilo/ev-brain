import { ChargerRecord, ChargerRepository } from "../ports/charger.repository";
import { ChargingSessionRepository } from "../ports/charging-session.repository";

export type ChargerWithConsumption = ChargerRecord & { totalEnergyWh: number };

export class ListChargersUseCase {
  constructor(
    private readonly chargerRepo: ChargerRepository,
    private readonly sessionRepo: ChargingSessionRepository,
  ) {}

  async execute(siteId: string): Promise<ChargerWithConsumption[]> {
    const [chargers, totals] = await Promise.all([this.chargerRepo.findAllBySite(siteId), this.sessionRepo.sumEnergyByChargerForSite(siteId)]);

    return chargers.map((charger) => ({ ...charger, totalEnergyWh: totals[charger.chargerId] ?? 0 }));
  }
}
