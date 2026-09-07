/**
 * Defensa en profundidad: SettleChargingSessionUseCase ya clampea el costo
 * al saldo disponible antes de llamar a esto (ver charging-session.ts), así
 * que en uso normal amountCents nunca debería exceder balanceCents. Este
 * clamp existe igual como invariante del propio dominio, no solo del caso
 * de uso que lo invoca hoy.
 */
export function debit(balanceCents: number, amountCents: number): number {
  return Math.max(balanceCents - amountCents, 0);
}

export function credit(balanceCents: number, amountCents: number): number {
  return balanceCents + amountCents;
}
