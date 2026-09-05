import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { canAdministerSite } from "../../../domain/authorization/role-policy";

/**
 * Va después de SessionGuard en la cadena (request.user ya viene resuelto).
 * Sin :siteId en la ruta -- el "recurso" es siempre el propio sitio del
 * admin, así que se compara contra sí mismo; el chequeo real vale cuando
 * llegue multi-tenancy y las rutas ganen el prefijo :siteId.
 */
@Injectable()
export class SiteAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!canAdministerSite(user, user.siteId)) {
      throw new ForbiddenException("se requiere rol de administrador del conjunto");
    }
    return true;
  }
}
