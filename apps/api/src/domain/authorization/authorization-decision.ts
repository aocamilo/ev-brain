export type AuthorizationDecision =
  | { authorized: true; maxCurrentMa: number; quotaWh: number }
  | { authorized: false; reason: string };
