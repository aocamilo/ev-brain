/**
 * Puerto de pasarela de pago. WompiPaymentGateway es hoy el único adapter
 * (infrastructure/payments/wompi-payment-gateway.ts) -- cualquier pasarela
 * futura solo necesita implementar esta misma interfaz, sin tocar dominio,
 * casos de uso, ni el controlador HTTP.
 */
export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string;
  reference: string;
  /** Firma de integridad para que el checkout no pueda manipularse con otro monto. */
  signature: string;
  /** Ausente cuando la pasarela no acepta esa URL (ver WompiPaymentGateway.buildCheckout). */
  redirectUrl?: string;
}

export type WebhookTransactionStatus = "approved" | "declined" | "voided" | "pending" | "error";

export interface WebhookResult {
  reference: string;
  status: WebhookTransactionStatus;
  providerTransactionId: string;
  amountCents: number;
}

export interface PaymentGatewayPort {
  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams;
  /** Devuelve null si el checksum no es válido -- el caller no debe procesar nada en ese caso. */
  parseWebhookEvent(rawBody: string, headers: Record<string, string>): WebhookResult | null;
  /**
   * Consulta el estado de una transacción directamente a la pasarela (no al
   * cliente). Es el camino de conciliación cuando el webhook no llega o se
   * demora -- null si la pasarela no conoce ese id.
   */
  fetchTransaction(providerTransactionId: string): Promise<WebhookResult | null>;
}
