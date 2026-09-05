import { quotaWhFor } from "../tariff/energy-pricing";
import { I_MIN_MA, U16_MAX, MAX_QUOTA_WH, MIN_GRANTABLE_QUOTA_WH } from "../shared/protocol-limits";
import { AuthorizationDecision } from "./authorization-decision";

export interface AuthorizationInput {
  chargerStatus: string;
  chargerMaxCurrentMa: number;
  balanceCents: number;
  pricePerKwhCents: number;
}

export function decide(input: AuthorizationInput): AuthorizationDecision {
  if (input.chargerStatus !== "enabled") {
    return { authorized: false, reason: "charger_disabled" };
  }

  const quotaWh = quotaWhFor(input.balanceCents, input.pricePerKwhCents);
  if (quotaWh < MIN_GRANTABLE_QUOTA_WH) {
    return { authorized: false, reason: "insufficient_balance" };
  }

  const maxCurrentMa = Math.min(Math.max(input.chargerMaxCurrentMa, I_MIN_MA), U16_MAX);

  return {
    authorized: true,
    maxCurrentMa,
    quotaWh: Math.min(quotaWh, MAX_QUOTA_WH),
  };
}
