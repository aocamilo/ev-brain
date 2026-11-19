import { createHash } from "node:crypto";
import { WompiPaymentGateway } from "./wompi-payment-gateway";

const CONFIG = { publicKey: "pub_test_abc", integritySecret: "test_integrity_xyz", eventsSecret: "test_events_xyz", apiBaseUrl: "https://sandbox.wompi.co/v1" };

function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

describe("WompiPaymentGateway", () => {
  describe("buildCheckout", () => {
    it("computes the integrity signature over reference + amount + currency + secret", () => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const checkout = gateway.buildCheckout({ reference: "topup_1", amountCents: 500_000, redirectUrl: "https://app.example.com/return" });

      expect(checkout).toEqual({
        publicKey: "pub_test_abc",
        amountCents: 500_000,
        currency: "COP",
        reference: "topup_1",
        signature: sha256Hex(`topup_1500000COPtest_integrity_xyz`),
        redirectUrl: "https://app.example.com/return",
      });
    });
  });

  describe("buildCheckout with a local redirect URL", () => {
    it.each(["http://localhost:5173/app", "http://127.0.0.1:5173/app", "http://192.168.1.20:5173/app", "not a url"])("omits redirectUrl %s, which Wompi's checkout rejects with 403", (redirectUrl) => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const checkout = gateway.buildCheckout({ reference: "topup_1", amountCents: 500_000, redirectUrl });

      expect(checkout.redirectUrl).toBeUndefined();
      expect(checkout.signature).toBe(sha256Hex(`topup_1500000COPtest_integrity_xyz`));
    });
  });

  describe("parseWebhookEvent", () => {
    function buildEvent(overrides?: Partial<{ status: string; reference: string; amountInCents: number; id: string; timestamp: number }>) {
      const timestamp = overrides?.timestamp ?? 1_700_000_000;
      const transaction = {
        id: overrides?.id ?? "tx-1",
        status: overrides?.status ?? "APPROVED",
        amount_in_cents: overrides?.amountInCents ?? 500_000,
        reference: overrides?.reference ?? "topup_1",
      };
      const properties = ["transaction.id", "transaction.status", "transaction.amount_in_cents"];
      const checksumInput = properties.map((p) => String(transaction[p.split(".")[1] as keyof typeof transaction])).join("") + timestamp + CONFIG.eventsSecret;
      const checksum = sha256Hex(checksumInput);
      const body = { event: "transaction.updated", data: { transaction }, sent_at: new Date().toISOString(), timestamp, signature: { properties, checksum } };
      return { body: JSON.stringify(body), checksum };
    }

    it("returns null when the checksum header does not match", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body } = buildEvent();

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": "not-the-real-checksum" });

      expect(result).toBeNull();
    });

    it("parses an approved event with a valid checksum", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent({ status: "APPROVED" });

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": checksum });

      expect(result).toEqual({ reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 });
    });

    it("maps DECLINED to the declined status", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent({ status: "DECLINED" });

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": checksum });

      expect(result?.status).toBe("declined");
    });

    it("finds the checksum header regardless of casing", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent();

      const result = gateway.parseWebhookEvent(body, { "X-EVENT-CHECKSUM": checksum });

      expect(result).toEqual({ reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 });
    });

    it("maps PENDING to the pending status", () => {
      const gateway = new WompiPaymentGateway(CONFIG);
      const { body, checksum } = buildEvent({ status: "PENDING" });

      const result = gateway.parseWebhookEvent(body, { "x-event-checksum": checksum });

      expect(result?.status).toBe("pending");
    });

    it("returns null when the body is not valid JSON", () => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const result = gateway.parseWebhookEvent("not json", { "x-event-checksum": "whatever" });

      expect(result).toBeNull();
    });

    it("returns null when the body is empty", () => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const result = gateway.parseWebhookEvent("", { "x-event-checksum": "whatever" });

      expect(result).toBeNull();
    });

    it("returns null when the payload is missing the expected shape", () => {
      const gateway = new WompiPaymentGateway(CONFIG);

      const result = gateway.parseWebhookEvent(JSON.stringify({ foo: "bar" }), { "x-event-checksum": "whatever" });

      expect(result).toBeNull();
    });
  });
});
