import { Injectable } from "@nestjs/common";
import { IncomingHttpHeaders } from "http";
import { PrismaService } from "../persistence/prisma.service";
import { ResolvedSession, SessionResolverPort } from "../http/auth/session-resolver.port";
import { getAuthInstance } from "./auth-instance";
import { loadAuthConfig } from "./auth-config";

interface BetterAuthSessionUser {
  id: string;
  email: string;
  role?: string | null;
  siteId?: string | null;
}

@Injectable()
export class BetterAuthSessionResolver implements SessionResolverPort {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(headers: IncomingHttpHeaders): Promise<ResolvedSession | null> {
    const auth = await getAuthInstance(this.prisma, loadAuthConfig());
    const result = await auth.api.getSession({ headers: toFetchHeaders(headers) });
    if (!result?.user) return null;

    const user = result.user as unknown as BetterAuthSessionUser;
    return {
      id: user.id,
      email: user.email,
      role: user.role ?? "resident",
      siteId: user.siteId ?? "",
    };
  }
}

function toFetchHeaders(headers: IncomingHttpHeaders): Headers {
  const fetchHeaders = new Headers();
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) fetchHeaders.append(key, v);
    } else {
      fetchHeaders.set(key, value);
    }
  }
  return fetchHeaders;
}
