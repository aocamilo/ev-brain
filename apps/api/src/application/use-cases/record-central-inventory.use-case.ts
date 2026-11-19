import { SiteRepository } from "../ports/site.repository";
import { ChargerRepository } from "../ports/charger.repository";
import { ClockPort } from "../ports/clock.port";

export interface InventoryCharger {
  chargerId: number;
  online: boolean;
  fwVersion?: string | null;
  state?: string | null;
  mode?: string | null;
  ip?: string | null;
}

export interface CentralInventory {
  centralFwVersion?: string | null;
  chargers: InventoryCharger[];
}

/**
 * central/inventory es retained y describe el bus ESP-NOW completo: un
 * cargador registrado que no aparece en la lista se marca offline. Los
 * cargadores que reporta la central pero que nadie registró en el panel se
 * ignoran -- el alta es siempre explícita (CreateChargerUseCase).
 */
export class RecordCentralInventoryUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
    private readonly clock: ClockPort,
  ) {}

  async execute(mqttSiteId: string, inventory: CentralInventory): Promise<void> {
    const site = await this.siteRepo.findByMqttSiteId(mqttSiteId);
    if (!site) return;

    if (typeof inventory.centralFwVersion === "string" && inventory.centralFwVersion.length > 0) {
      await this.siteRepo.updateCentralFwVersion(site.id, inventory.centralFwVersion);
    }

    const now = this.clock.now();
    const reported = new Map(inventory.chargers.map((c) => [c.chargerId, c]));
    const registered = await this.chargerRepo.findAllBySite(site.id);

    for (const charger of registered) {
      const entry = reported.get(charger.chargerId);
      if (!entry) {
        await this.chargerRepo.updateInventory(site.id, charger.chargerId, { online: false });
        continue;
      }
      await this.chargerRepo.updateInventory(site.id, charger.chargerId, {
        online: entry.online === true,
        ...(entry.fwVersion !== undefined ? { fwVersion: entry.fwVersion } : {}),
        ...(entry.state !== undefined ? { lastState: entry.state } : {}),
        ...(entry.mode !== undefined ? { mode: entry.mode } : {}),
        // lastSeenAt = última vez que la central lo vio vivo, no la última vez que llegó un inventario.
        ...(entry.online === true ? { lastSeenAt: now } : {}),
      });
    }
  }
}
