import { VerifyTopUpUseCase } from "./verify-top-up.use-case";
import { FakePaymentGateway, FakeWalletTransactionRepository } from "../test-support/fakes";
import { WebhookTransactionStatus } from "../ports/payment-gateway.port";

async function setup(status: WebhookTransactionStatus, overrides?: { amountCents?: number }) {
  const gateway = new FakePaymentGateway();
  const walletRepo = new FakeWalletTransactionRepository();
  await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
  gateway.transactions.set("tx-1", { reference: "topup_1", status, providerTransactionId: "tx-1", amountCents: overrides?.amountCents ?? 500_000 });
  return { walletRepo, useCase: new VerifyTopUpUseCase(gateway, walletRepo) };
}

describe("VerifyTopUpUseCase", () => {
  it("credits the top-up when the gateway reports it approved", async () => {
    const { walletRepo, useCase } = await setup("approved");

    const result = await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    expect(result).toEqual({ ok: true, status: "confirmed" });
    expect((await walletRepo.findTopUp("topup_1"))?.status).toBe("confirmed");
  });

  it("is idempotent: verifying an already confirmed top-up reports confirmed without failing", async () => {
    const { useCase } = await setup("approved");
    await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    const result = await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    expect(result).toEqual({ ok: true, status: "confirmed" });
  });

  it("leaves the top-up pending while the gateway has not resolved the payment", async () => {
    const { walletRepo, useCase } = await setup("pending");

    const result = await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    expect(result).toEqual({ ok: true, status: "pending" });
    expect((await walletRepo.findTopUp("topup_1"))?.status).toBe("pending");
  });

  it("marks the top-up failed when the payment was declined", async () => {
    const { walletRepo, useCase } = await setup("declined");

    const result = await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    expect(result).toEqual({ ok: true, status: "failed" });
    expect((await walletRepo.findTopUp("topup_1"))?.status).toBe("failed");
  });

  it("does not credit when the approved amount differs from the one requested", async () => {
    const { walletRepo, useCase } = await setup("approved", { amountCents: 100 });

    const result = await useCase.execute({ userId: "user-1", transactionId: "tx-1" });

    expect(result).toEqual({ ok: true, status: "failed" });
    expect((await walletRepo.findTopUp("topup_1"))?.status).toBe("failed");
  });

  it("rejects a transaction that belongs to another user's top-up", async () => {
    const { walletRepo, useCase } = await setup("approved");

    const result = await useCase.execute({ userId: "someone-else", transactionId: "tx-1" });

    expect(result).toEqual({ ok: false, reason: "transaction_not_found" });
    expect((await walletRepo.findTopUp("topup_1"))?.status).toBe("pending");
  });

  it("rejects a transaction id the gateway does not know", async () => {
    const { useCase } = await setup("approved");

    const result = await useCase.execute({ userId: "user-1", transactionId: "nope" });

    expect(result).toEqual({ ok: false, reason: "transaction_not_found" });
  });
});
