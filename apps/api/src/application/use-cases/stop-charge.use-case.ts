import { SiteRepository } from "../ports/site.repository";
import { ChargerRepository } from "../ports/charger.repository";
import { CentralGatewayPort } from "../ports/central-gateway.port";

export type StopChargeResult = { ok: true } | { ok: false; reason: "no_charger_assigned" };

export class StopChargeUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
    private readonly gateway: CentralGatewayPort,
  ) {}

  async executeForUser(userId: string, reason: string): Promise<StopChargeResult> {
    const charger = await this.chargerRepo.findByUserId(userId);
    if (!charger) return { ok: false, reason: "no_charger_assigned" };

    const site = await this.siteRepo.findById(charger.siteId);
    if (!site) return { ok: false, reason: "no_charger_assigned" };

    await this.gateway.publishStopCommand(site.mqttSiteId, { charger_id: charger.chargerId, reason });
    return { ok: true };
  }

  async executeForSiteAndCharger(siteId: string, chargerId: number, reason: string): Promise<StopChargeResult> {
    const charger = await this.chargerRepo.findBySiteAndChargerId(siteId, chargerId);
    if (!charger) return { ok: false, reason: "no_charger_assigned" };

    const site = await this.siteRepo.findById(siteId);
    if (!site) return { ok: false, reason: "no_charger_assigned" };

    await this.gateway.publishStopCommand(site.mqttSiteId, { charger_id: charger.chargerId, reason });
    return { ok: true };
  }
}
