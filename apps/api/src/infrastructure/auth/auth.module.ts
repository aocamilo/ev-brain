import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PersistenceModule } from "../persistence/persistence.module";
import { PrismaModule } from "../persistence/prisma.module";
import { PrismaService } from "../persistence/prisma.service";
import { SESSION_RESOLVER } from "../http/auth/session-resolver.port";
import { HeaderSessionResolver } from "../http/auth/header-session-resolver";
import { BetterAuthSessionResolver } from "./better-auth-session.resolver";
import { USER_REPOSITORY } from "../../application/tokens";
import { UserRepository } from "../../application/ports/user.repository";

/**
 * AUTH_DEV_HEADER=true (nunca en producción) cambia el resolver real de
 * Better Auth por uno que lee x-user-id -- escape hatch para no perder el
 * camino de verificación manual contra la central física (docs/72) sin
 * abrir un navegador. Por defecto false: estrictamente menos superficie
 * que el DevUserGuard anterior, que estaba siempre activo.
 */
@Module({
  imports: [PrismaModule, PersistenceModule],
  providers: [
    {
      provide: SESSION_RESOLVER,
      useFactory: (
        config: ConfigService,
        prisma: PrismaService,
        userRepo: UserRepository,
      ) => {
        if (config.get<string>("AUTH_DEV_HEADER") === "true") {
          return new HeaderSessionResolver(userRepo);
        }
        return new BetterAuthSessionResolver(prisma);
      },
      inject: [ConfigService, PrismaService, USER_REPOSITORY],
    },
  ],
  exports: [SESSION_RESOLVER],
})
export class AuthModule {}
