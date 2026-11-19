import { Module } from "@nestjs/common";
import { ApplicationModule } from "../../application/application.module";
import { PersistenceModule } from "../persistence/persistence.module";
import { AuthModule } from "../auth/auth.module";
import { MqttGatewayModule } from "../mqtt/mqtt-gateway.module";
import { MeChargerController } from "./me-charger.controller";
import { AdminController } from "./admin.controller";
import { AuthConfigController } from "./auth-config.controller";
import { WalletController } from "./wallet.controller";
import { AdminFirmwareController } from "./admin-firmware.controller";
import { FirmwareDownloadController } from "./firmware-download.controller";
import { SessionGuard } from "./auth/session.guard";
import { SiteAdminGuard } from "./auth/site-admin.guard";

@Module({
  imports: [ApplicationModule, PersistenceModule, AuthModule, MqttGatewayModule],
  controllers: [
    MeChargerController,
    AdminController,
    AuthConfigController,
    WalletController,
    AdminFirmwareController,
    FirmwareDownloadController,
  ],
  providers: [SessionGuard, SiteAdminGuard],
})
export class HttpModule {}
