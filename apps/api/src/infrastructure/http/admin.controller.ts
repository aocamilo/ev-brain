import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, Patch, Post, UseGuards } from "@nestjs/common";
import { SITE_REPOSITORY, CHARGER_REPOSITORY } from "../../application/tokens";
import { SiteRepository } from "../../application/ports/site.repository";
import { ChargerRepository } from "../../application/ports/charger.repository";
import { UpdateSiteConfigUseCase } from "../../application/use-cases/update-site-config.use-case";
import { UpdateChargerUseCase } from "../../application/use-cases/update-charger.use-case";
import { StopChargeUseCase } from "../../application/use-cases/stop-charge.use-case";
import { SessionGuard } from "./auth/session.guard";
import { SiteAdminGuard } from "./auth/site-admin.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";
import { UpdateSiteConfigDto } from "./dto/update-site-config.dto";
import { UpdateChargerDto } from "./dto/update-charger.dto";

@Controller("admin")
@UseGuards(SessionGuard, SiteAdminGuard)
export class AdminController {
  constructor(
    @Inject(SITE_REPOSITORY) private readonly siteRepo: SiteRepository,
    @Inject(CHARGER_REPOSITORY) private readonly chargerRepo: ChargerRepository,
    private readonly updateSiteConfig: UpdateSiteConfigUseCase,
    private readonly updateCharger: UpdateChargerUseCase,
    private readonly stopCharge: StopChargeUseCase,
  ) {}

  @Get("site")
  async getSite(@CurrentUser() user: AuthenticatedUser) {
    const site = await this.siteRepo.findById(user.siteId);
    if (!site) throw new NotFoundException("sitio no encontrado");
    return site;
  }

  @Patch("site")
  async patchSite(@CurrentUser() user: AuthenticatedUser, @Body() body: UpdateSiteConfigDto) {
    const result = await this.updateSiteConfig.execute(user.siteId, body);
    if (!result.ok) {
      if (result.reason === "not_found") throw new NotFoundException(result.reason);
      throw new BadRequestException(result.reason);
    }
    return result;
  }

  @Get("chargers")
  async listChargers(@CurrentUser() user: AuthenticatedUser) {
    return this.chargerRepo.findAllBySite(user.siteId);
  }

  @Post("chargers/:chargerId/stop")
  @HttpCode(202)
  async stopCharger(@CurrentUser() user: AuthenticatedUser, @Param("chargerId", ParseIntPipe) chargerId: number) {
    const result = await this.stopCharge.executeForSiteAndCharger(user.siteId, chargerId, "admin_stopped");
    if (!result.ok) throw new NotFoundException(result.reason);
    return result;
  }

  @Patch("chargers/:chargerId")
  async patchCharger(
    @CurrentUser() user: AuthenticatedUser,
    @Param("chargerId", ParseIntPipe) chargerId: number,
    @Body() body: UpdateChargerDto,
  ) {
    const result = await this.updateCharger.execute(user.siteId, chargerId, body);
    if (!result.ok) throw new NotFoundException(result.reason);
    return result.charger;
  }
}
