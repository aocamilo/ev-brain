import { validateSiteConfig } from "../../domain/site/site-config-policy";
import { SiteConfigPatch, SiteRepository } from "../ports/site.repository";
import { PublishSiteConfigUseCase } from "./publish-site-config.use-case";

export type UpdateSiteConfigResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "invalid_safety_factor" | "max_current_exceeds_capacity" | "fallback_exceeds_max_current" | "invalid_price" };

export class UpdateSiteConfigUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly publishSiteConfig: PublishSiteConfigUseCase,
  ) {}

  async execute(siteId: string, patch: SiteConfigPatch): Promise<UpdateSiteConfigResult> {
    const site = await this.siteRepo.findById(siteId);
    if (!site) return { ok: false, reason: "not_found" };

    const validation = validateSiteConfig({ ...patch, siteCapacityMa: site.siteCapacityMa });
    if (!validation.ok) return validation;

    await this.siteRepo.updateConfig(siteId, patch);
    await this.publishSiteConfig.execute(siteId);
    return { ok: true };
  }
}
