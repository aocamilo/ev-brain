export interface SessionRoleInput {
  role: string;
  siteId: string;
}

export function canAdministerSite(session: SessionRoleInput, siteId: string): boolean {
  return session.role === "site_admin" && session.siteId === siteId;
}
