import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { SessionGuard } from "./session.guard";
import { SessionResolverPort } from "./session-resolver.port";

function makeContext(headers: Record<string, string>): ExecutionContext {
  const request: any = { headers };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as ExecutionContext;
}

class FakeResolver implements SessionResolverPort {
  constructor(private readonly session: any) {}
  async resolve() {
    return this.session;
  }
}

describe("SessionGuard", () => {
  it("allows the request and attaches the resolved session as request.user", async () => {
    const session = { id: "u1", email: "a@b.com", role: "resident", siteId: "s1" };
    const guard = new SessionGuard(new FakeResolver(session));
    const context = makeContext({});

    const allowed = await guard.canActivate(context);

    expect(allowed).toBe(true);
    expect(context.switchToHttp().getRequest().user).toEqual(session);
  });

  it("throws UnauthorizedException when the resolver finds no session", async () => {
    const guard = new SessionGuard(new FakeResolver(null));
    const context = makeContext({});

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });
});
