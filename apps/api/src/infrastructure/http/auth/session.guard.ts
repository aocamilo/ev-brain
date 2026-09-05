import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { SESSION_RESOLVER, SessionResolverPort } from "./session-resolver.port";

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(SESSION_RESOLVER) private readonly resolver: SessionResolverPort) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const session = await this.resolver.resolve(request.headers);
    if (!session) {
      throw new UnauthorizedException("sesión inválida o inexistente");
    }
    request.user = session;
    return true;
  }
}
