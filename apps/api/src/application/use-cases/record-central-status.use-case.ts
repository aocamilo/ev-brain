import { SiteRepository } from "../ports/site.repository";
import { ClockPort } from "../ports/clock.port";
import { PublishSiteConfigUseCase } from "./publish-site-config.use-case";

export class RecordCentralStatusUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly publishSiteConfig: PublishSiteConfigUseCase,
    private readonly clock: ClockPort,
  ) {}

  async execute(mqttSiteId: string, status: string, fwVersion?: string | null): Promise<void> {
    const site = await this.siteRepo.findByMqttSiteId(mqttSiteId);
    if (!site) return;

    await this.siteRepo.updateCentralStatus(site.id, status, this.clock.now());

    // El LWT "offline" no trae fw_version -- solo se pisa cuando viene.
    if (typeof fwVersion === "string" && fwVersion.length > 0) {
      await this.siteRepo.updateCentralFwVersion(site.id, fwVersion);
    }

    // El retained ya cubre esto, pero republicar al reconectar es cinturón
    // y tirantes barato — y confirma en los logs que la central efectivamente
    // recibió su config tras el reinicio.
    if (status === "online") {
      await this.publishSiteConfig.execute(site.id);
    }
  }
}
