import { Module } from "@nestjs/common";
import { ApplicationModule } from "../../application/application.module";
import { PersistenceModule } from "../persistence/persistence.module";
import { AuthModule } from "../auth/auth.module";
import { MeChargerController } from "./me-charger.controller";
import { AdminController } from "./admin.controller";
import { AuthConfigController } from "./auth-config.controller";
import { SessionGuard } from "./auth/session.guard";
import { SiteAdminGuard } from "./auth/site-admin.guard";

@Module({
  imports: [ApplicationModule, PersistenceModule, AuthModule],
  controllers: [MeChargerController, AdminController, AuthConfigController],
  providers: [SessionGuard, SiteAdminGuard],
})
export class HttpModule {}
