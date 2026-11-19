export type ConfirmTopUpResult = { ok: true; userId: string; amountCents: number } | { ok: false; reason: "not_found" | "not_pending" };

export type TopUpStatus = "pending" | "confirmed" | "failed";

export interface TopUpRecord {
  userId: string;
  amountCents: number;
  status: TopUpStatus;
}

export interface WalletTransactionRepository {
  findTopUp(providerReference: string): Promise<TopUpRecord | null>;
  createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void>;
  /**
   * Idempotente: si la fila ya no está "pending" (doble entrega del
   * webhook) o no existe, retorna { ok: false } sin tocar el saldo.
   */
  confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult>;
  markFailed(providerReference: string): Promise<void>;
}
