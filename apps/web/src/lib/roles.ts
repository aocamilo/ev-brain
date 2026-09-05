export type Role = "resident" | "site_admin";

export function isSiteAdmin(role: string | undefined): role is "site_admin" {
  return role === "site_admin";
}

export function homePathFor(role: string | undefined): string {
  return isSiteAdmin(role) ? "/admin" : "/app";
}
