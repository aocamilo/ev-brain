import { Inject, Injectable } from "@nestjs/common";
import { IncomingHttpHeaders } from "http";
import { USER_REPOSITORY } from "../../../application/tokens";
import { UserRepository } from "../../../application/ports/user.repository";
import { ResolvedSession, SessionResolverPort } from "./session-resolver.port";

/**
 * Lee x-user-id y completa el resto desde la base. Dos usos: (1) en los
 * tests, reemplaza a BetterAuthSessionResolver vía overrideProvider (ver
 * test/support/test-app.ts) -- nunca dispara el import() de better-auth;
 * (2) en dev, si AUTH_DEV_HEADER=true, para no perder el camino de
 * verificación manual contra la central física (docs/72) sin abrir un
 * navegador. Es estrictamente menos superficie que el DevUserGuard
 * anterior, que estaba siempre activo.
 */
@Injectable()
export class HeaderSessionResolver implements SessionResolverPort {
  constructor(@Inject(USER_REPOSITORY) private readonly userRepo: UserRepository) {}

  async resolve(headers: IncomingHttpHeaders): Promise<ResolvedSession | null> {
    const raw = headers["x-user-id"];
    const userId = Array.isArray(raw) ? raw[0] : raw;
    if (!userId) return null;

    const user = await this.userRepo.findById(userId);
    if (!user) return null;

    return { id: user.id, email: user.email, role: user.role, siteId: user.siteId };
  }
}
