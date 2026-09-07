import { createHash } from "node:crypto";
import { CheckoutParams, PaymentGatewayPort, WebhookResult, WebhookTransactionStatus } from "../../application/ports/payment-gateway.port";
import { WompiConfig } from "./wompi-config";

const CURRENCY = "COP";

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

function statusFromWompi(status: string): WebhookTransactionStatus {
  switch (status) {
    case "APPROVED":
      return "approved";
    case "DECLINED":
      return "declined";
    case "VOIDED":
      return "voided";
    case "PENDING":
      return "pending";
    default:
      return "error";
  }
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => (acc && typeof acc === "object" ? (acc as Record<string, unknown>)[key] : undefined), obj);
}

interface WompiWebhookPayload {
  data: { transaction: { id: string; status: string; amount_in_cents: number; reference: string } };
  timestamp: number;
  signature: { properties: string[]; checksum: string };
}

export class WompiPaymentGateway implements PaymentGatewayPort {
  constructor(private readonly config: WompiConfig) {}

  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams {
    const signature = sha256Hex(`${input.reference}${input.amountCents}${CURRENCY}${this.config.integritySecret}`);
    return {
      publicKey: this.config.publicKey,
      amountCents: input.amountCents,
      currency: CURRENCY,
      reference: input.reference,
      signature,
      redirectUrl: input.redirectUrl,
    };
  }

  parseWebhookEvent(rawBody: string, headers: Record<string, string>): WebhookResult | null {
    let payload: WompiWebhookPayload;
    try {
      payload = JSON.parse(rawBody) as WompiWebhookPayload;
    } catch {
      return null;
    }
    if (!payload?.signature?.properties || !Array.isArray(payload.signature.properties) || !payload?.data?.transaction) {
      return null;
    }

    const receivedChecksum = getHeaderCaseInsensitive(headers, "x-event-checksum");
    if (!receivedChecksum) return null;

    const concatenatedProperties = payload.signature.properties
      .map((property) => String(getPath({ transaction: payload.data.transaction }, property) ?? ""))
      .join("");
    const expectedChecksum = sha256Hex(`${concatenatedProperties}${payload.timestamp}${this.config.eventsSecret}`);
    if (expectedChecksum !== receivedChecksum) return null;

    const { transaction } = payload.data;
    return {
      reference: transaction.reference,
      status: statusFromWompi(transaction.status),
      providerTransactionId: transaction.id,
      amountCents: transaction.amount_in_cents,
    };
  }
}
