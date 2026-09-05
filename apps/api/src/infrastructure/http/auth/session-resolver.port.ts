import { IncomingHttpHeaders } from "http";

export interface ResolvedSession {
  id: string;
  email: string;
  role: string;
  siteId: string;
}

/**
 * Va en infrastructure/http/auth/, no en application/ports/: ningún caso de
 * uso necesita una sesión HTTP -- los tokens de application/tokens.ts son
 * puertos de dominio, este es un puerto de la capa HTTP.
 */
export interface SessionResolverPort {
  resolve(headers: IncomingHttpHeaders): Promise<ResolvedSession | null>;
}

export const SESSION_RESOLVER = Symbol("SessionResolverPort");
