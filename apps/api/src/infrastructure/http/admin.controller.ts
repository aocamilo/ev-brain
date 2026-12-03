import { BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { SITE_REPOSITORY, USER_REPOSITORY } from "../../application/tokens";
import { SiteRepository } from "../../application/ports/site.repository";
import { UserRepository } from "../../application/ports/user.repository";
import { UpdateSiteConfigUseCase } from "../../application/use-cases/update-site-config.use-case";
import { UpdateChargerUseCase } from "../../application/use-cases/update-charger.use-case";
import { CreateChargerUseCase } from "../../application/use-cases/create-charger.use-case";
import { ListChargersUseCase } from "../../application/use-cases/list-chargers.use-case";
import { StopChargeUseCase } from "../../application/use-cases/stop-charge.use-case";
import { MqttActivityLogService } from "../mqtt/mqtt-activity-log.service";
import { SessionGuard } from "./auth/session.guard";
import { SiteAdminGuard } from "./auth/site-admin.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";
import { UpdateSiteConfigDto } from "./dto/update-site-config.dto";
import { UpdateChargerDto } from "./dto/update-charger.dto";
import { CreateChargerDto } from "./dto/create-charger.dto";

const DEFAULT_MQTT_LOG_LIMIT = 100;
const MAX_MQTT_LOG_LIMIT = 200;

@Controller("admin")
@UseGuards(SessionGuard, SiteAdminGuard)
export class AdminController {
  constructor(
    @Inject(SITE_REPOSITORY) private readonly siteRepo: SiteRepository,
    @Inject(USER_REPOSITORY) private readonly userRepo: UserRepository,
    private readonly updateSiteConfig: UpdateSiteConfigUseCase,
    private readonly updateCharger: UpdateChargerUseCase,
    private readonly createCharger: CreateChargerUseCase,
    private readonly listChargers: ListChargersUseCase,
    private readonly stopCharge: StopChargeUseCase,
    private readonly mqttActivityLog: MqttActivityLogService,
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
  async getChargers(@CurrentUser() user: AuthenticatedUser) {
    return this.listChargers.execute(user.siteId);
  }

  @Post("chargers")
  async postCharger(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateChargerDto) {
    const result = await this.createCharger.execute(user.siteId, body);
    if (!result.ok) throw new BadRequestException(result.reason);
    return result.charger;
  }

  @Get("residents")
  async getResidents(@CurrentUser() user: AuthenticatedUser) {
    const users = await this.userRepo.findAllBySite(user.siteId);
    // Cualquier persona del sitio puede tener cargador: también un admin (p. ej.
    // la cuenta que paga en "free mode"). La asignación no depende del rol.
    return users
      .filter((u) => u.role === "resident" || u.role === "site_admin")
      .map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role }));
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

  @Get("mqtt-log")
  async getMqttLog(@CurrentUser() user: AuthenticatedUser, @Query("limit") limitParam?: string) {
    const site = await this.siteRepo.findById(user.siteId);
    if (!site) throw new NotFoundException("sitio no encontrado");

    const limit = clamp(Number.parseInt(limitParam ?? "", 10), 1, MAX_MQTT_LOG_LIMIT, DEFAULT_MQTT_LOG_LIMIT);
    return this.mqttActivityLog.getRecent(site.mqttSiteId, limit);
  }
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}
