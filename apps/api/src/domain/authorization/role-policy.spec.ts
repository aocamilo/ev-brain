import { canAdministerSite } from "./role-policy";

describe("canAdministerSite", () => {
  it("allows a site_admin whose siteId matches the resource's siteId", () => {
    expect(canAdministerSite({ role: "site_admin", siteId: "site-1" }, "site-1")).toBe(true);
  });

  it("rejects a site_admin from a different site", () => {
    expect(canAdministerSite({ role: "site_admin", siteId: "site-1" }, "site-2")).toBe(false);
  });

  it("rejects a resident even within their own site", () => {
    expect(canAdministerSite({ role: "resident", siteId: "site-1" }, "site-1")).toBe(false);
  });
});
