import { ConfirmTopUpUseCase } from "./confirm-top-up.use-case";
import { FakePaymentGateway, FakeWalletTransactionRepository } from "../test-support/fakes";

describe("ConfirmTopUpUseCase", () => {
  it("returns invalid_signature and does nothing when the gateway rejects the checksum", async () => {
    const gateway = new FakePaymentGateway();
    gateway.nextWebhookResult = null;
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("marks the transaction failed and returns ok when the payment was declined", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "declined", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: true });
    expect(await walletRepo.confirmTopUp("topup_1")).toEqual({ ok: false, reason: "not_pending" });
  });

  it("confirms and credits the balance when the payment was approved", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: true });
    expect(await walletRepo.confirmTopUp("topup_1")).toEqual({ ok: false, reason: "not_pending" });
  });

  it("does not mark the transaction failed when the payment is still pending (e.g. PSE)", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "pending", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    const result = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(result).toEqual({ ok: true });
    // Sigue pending: una entrega posterior APPROVED todavía debe poder confirmarla.
    expect(await walletRepo.confirmTopUp("topup_1")).toEqual({ ok: true, userId: "user-1", amountCents: 500_000 });
  });

  it("is idempotent: a repeated approved webhook for an already-confirmed reference is a no-op", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    await walletRepo.createPendingTopUp({ userId: "user-1", amountCents: 500_000, providerReference: "topup_1" });
    gateway.nextWebhookResult = { reference: "topup_1", status: "approved", providerTransactionId: "tx-1", amountCents: 500_000 };
    const useCase = new ConfirmTopUpUseCase(gateway, walletRepo);

    await useCase.execute({ rawBody: "{}", headers: {} });
    const secondDelivery = await useCase.execute({ rawBody: "{}", headers: {} });

    expect(secondDelivery).toEqual({ ok: true });
  });
});
