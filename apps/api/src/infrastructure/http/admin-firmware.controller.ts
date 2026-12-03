import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { MAX_FIRMWARE_BYTES } from "../../domain/firmware/firmware-release";
import { SITE_REPOSITORY } from "../../application/tokens";
import { SiteRepository } from "../../application/ports/site.repository";
import { UploadFirmwareReleaseUseCase } from "../../application/use-cases/upload-firmware-release.use-case";
import { ListFirmwareReleasesUseCase } from "../../application/use-cases/list-firmware-releases.use-case";
import { StartOtaDeploymentUseCase } from "../../application/use-cases/start-ota-deployment.use-case";
import { ListOtaDeploymentsUseCase } from "../../application/use-cases/list-ota-deployments.use-case";
import { GetSiteDevicesUseCase } from "../../application/use-cases/get-site-devices.use-case";
import { ChargerTelemetryDetailService } from "../mqtt/charger-telemetry-detail.service";
import { GridTelemetryService } from "../mqtt/grid-telemetry.service";
import { SessionGuard } from "./auth/session.guard";
import { SiteAdminGuard } from "./auth/site-admin.guard";
import { AuthenticatedUser, CurrentUser } from "./auth/current-user.decorator";
import { UploadFirmwareReleaseDto } from "./dto/upload-firmware-release.dto";
import { StartOtaDeploymentDto } from "./dto/start-ota-deployment.dto";

/** Lo mínimo que usamos del archivo de multer (evita depender de @types/multer). */
interface UploadedFirmwareFile {
  buffer: Buffer;
  size: number;
  originalname: string;
}

/**
 * Firmware y OTA (ver docs/70-operacion-y-despliegue.md). Mismos guards que
 * AdminController. Las rutas /admin/sites/:siteId/* llevan el siteId
 * explícito (pensando en un super_admin futuro), pero hoy un site_admin
 * solo puede operar sobre su propio sitio.
 */
@Controller("admin")
@UseGuards(SessionGuard, SiteAdminGuard)
export class AdminFirmwareController {
  constructor(
    @Inject(SITE_REPOSITORY) private readonly siteRepo: SiteRepository,
    private readonly uploadRelease: UploadFirmwareReleaseUseCase,
    private readonly listReleases: ListFirmwareReleasesUseCase,
    private readonly startOta: StartOtaDeploymentUseCase,
    private readonly listDeployments: ListOtaDeploymentsUseCase,
    private readonly getSiteDevices: GetSiteDevicesUseCase,
    private readonly telemetryDetail: ChargerTelemetryDetailService,
    private readonly gridTelemetry: GridTelemetryService,
  ) {}

  @Post("firmware/releases")
  // +1 byte: así multer deja pasar exactamente 4 MB y el rechazo fino (con
  // reason) lo da el caso de uso; por encima corta multer con 413 sin
  // bufferear más.
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_FIRMWARE_BYTES + 1, files: 1 } }))
  async postRelease(@UploadedFile() file: UploadedFirmwareFile | undefined, @Body() body: UploadFirmwareReleaseDto) {
    if (!file) throw new BadRequestException("falta el archivo (campo 'file')");
    const result = await this.uploadRelease.execute({ target: body.target, version: body.version, notes: body.notes, bytes: file.buffer });
    if (!result.ok) throw new BadRequestException(result.reason);
    const { storagePath: _storagePath, ...release } = result.release;
    return release;
  }

  @Get("firmware/releases")
  async getReleases() {
    return this.listReleases.execute();
  }

  @Post("sites/:siteId/ota")
  @HttpCode(202)
  async postOta(@CurrentUser() user: AuthenticatedUser, @Param("siteId") siteId: string, @Body() body: StartOtaDeploymentDto) {
    this.assertOwnSite(user, siteId);
    const result = await this.startOta.execute(siteId, body);
    if (!result.ok) {
      if (result.reason === "site_not_found" || result.reason === "release_not_found" || result.reason === "charger_not_found") {
        throw new NotFoundException(result.reason);
      }
      throw new BadRequestException(result.reason);
    }
    return result;
  }

  @Get("sites/:siteId/ota")
  async getOta(@CurrentUser() user: AuthenticatedUser, @Param("siteId") siteId: string) {
    this.assertOwnSite(user, siteId);
    return this.listDeployments.execute(siteId);
  }

  @Get("sites/:siteId/devices")
  async getDevices(@CurrentUser() user: AuthenticatedUser, @Param("siteId") siteId: string) {
    this.assertOwnSite(user, siteId);
    const result = await this.getSiteDevices.execute(siteId);
    if (!result.ok) throw new NotFoundException(result.reason);

    const site = await this.siteRepo.findById(siteId);
    const details = new Map(this.telemetryDetail.getLatest(site?.mqttSiteId ?? "").map((d) => [d.chargerId, d]));
    return {
      central: result.devices.central,
      chargers: result.devices.chargers.map((charger) => ({ ...charger, telemetry: details.get(charger.chargerId) ?? null })),
      // Acometida medida por el maestro (PZEM) y presupuesto EV que aplica; null si no reporta.
      grid: this.gridTelemetry.getLatest(site?.mqttSiteId ?? ""),
    };
  }

  private assertOwnSite(user: AuthenticatedUser, siteId: string) {
    if (user.siteId !== siteId) throw new ForbiddenException("sitio ajeno");
  }
}
