import { toCentralConfig } from "../../domain/site/site";
import { SiteRepository } from "../ports/site.repository";
import { CentralGatewayPort } from "../ports/central-gateway.port";

export class PublishSiteConfigUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly gateway: CentralGatewayPort,
  ) {}

  async execute(siteId: string): Promise<void> {
    const site = await this.siteRepo.findById(siteId);
    if (!site) return;
    await this.gateway.publishSiteConfig(site.mqttSiteId, toCentralConfig(site));
  }

  async executeAll(): Promise<void> {
    const sites = await this.siteRepo.findAll();
    for (const site of sites) {
      await this.gateway.publishSiteConfig(site.mqttSiteId, toCentralConfig(site));
    }
  }
}
