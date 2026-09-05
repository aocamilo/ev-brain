import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { SiteAdminGuard } from "./site-admin.guard";

function makeContext(user: any): ExecutionContext {
  const request: any = { user };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as ExecutionContext;
}

describe("SiteAdminGuard", () => {
  it("allows a site_admin", () => {
    const guard = new SiteAdminGuard();
    const context = makeContext({ id: "u1", email: "a@b.com", role: "site_admin", siteId: "s1" });

    expect(guard.canActivate(context)).toBe(true);
  });

  it("throws ForbiddenException for a resident", () => {
    const guard = new SiteAdminGuard();
    const context = makeContext({ id: "u1", email: "a@b.com", role: "resident", siteId: "s1" });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
