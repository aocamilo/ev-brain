import { SiteRepository } from "../ports/site.repository";
import { ChargerDeviceRecord, ChargerRepository } from "../ports/charger.repository";

export interface SiteDevices {
  central: { status: string; fwVersion: string | null; lastSeenAt: Date | null };
  chargers: ChargerDeviceRecord[];
}

export type GetSiteDevicesResult = { ok: true; devices: SiteDevices } | { ok: false; reason: "site_not_found" };

/** Inventario persistido (versión, online, estado). La telemetría en vivo la agrega la capa HTTP desde memoria. */
export class GetSiteDevicesUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
  ) {}

  async execute(siteId: string): Promise<GetSiteDevicesResult> {
    const site = await this.siteRepo.findById(siteId);
    if (!site) return { ok: false, reason: "site_not_found" };

    const chargers = await this.chargerRepo.findDevicesBySite(siteId);
    return {
      ok: true,
      devices: {
        central: { status: site.centralStatus, fwVersion: site.centralFwVersion ?? null, lastSeenAt: site.centralLastSeenAt ?? null },
        chargers,
      },
    };
  }
}
