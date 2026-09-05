import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { PublishSiteConfigUseCase } from "../../application/use-cases/publish-site-config.use-case";

@Injectable()
export class SiteConfigPublisherService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SiteConfigPublisherService.name);

  constructor(private readonly publishSiteConfig: PublishSiteConfigUseCase) {}

  async onApplicationBootstrap() {
    await this.publishSiteConfig.executeAll();
    this.logger.log("config publicada (retained) para todos los sitios");
  }
}
