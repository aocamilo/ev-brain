import { costCentsFor } from "../tariff/energy-pricing";

export interface SettleInput {
  totalEnergyWh: number;
  pricePerKwhCents: number;
  availableBalanceCents: number;
}

export interface SettleResult {
  costCents: number;
  unbilledCents: number;
}

/**
 * El costo se clampea siempre al saldo disponible: la energía real puede
 * superar la cuota otorgada (el último delta de telemetría puede pasarse),
 * pero el saldo del usuario nunca debe quedar negativo por eso. El
 * excedente no cobrado se reporta en unbilledCents para poder loguearlo.
 */
export function settle(input: SettleInput): SettleResult {
  const fullCostCents = costCentsFor(input.totalEnergyWh, input.pricePerKwhCents);
  const costCents = Math.min(fullCostCents, input.availableBalanceCents);
  return {
    costCents,
    unbilledCents: fullCostCents - costCents,
  };
}
