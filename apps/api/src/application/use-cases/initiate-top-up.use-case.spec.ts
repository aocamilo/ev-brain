import { InitiateTopUpUseCase } from "./initiate-top-up.use-case";
import { FakePaymentGateway, FakeWalletTransactionRepository } from "../test-support/fakes";

const REDIRECT_URL = "https://app.example.com/wallet/return";

describe("InitiateTopUpUseCase", () => {
  it("rejects a non-positive amount without touching the gateway or repository", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new InitiateTopUpUseCase(gateway, walletRepo, REDIRECT_URL);

    const result = await useCase.execute({ userId: "user-1", amountCents: 0 });

    expect(result).toEqual({ ok: false, reason: "invalid_amount" });
    expect(gateway.checkouts).toHaveLength(0);
  });

  it("creates a pending transaction and returns the checkout params", async () => {
    const gateway = new FakePaymentGateway();
    const walletRepo = new FakeWalletTransactionRepository();
    const useCase = new InitiateTopUpUseCase(gateway, walletRepo, REDIRECT_URL);

    const result = await useCase.execute({ userId: "user-1", amountCents: 500_000 });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.checkout.amountCents).toBe(500_000);
    expect(result.checkout.redirectUrl).toBe(REDIRECT_URL);
    expect(gateway.checkouts).toEqual([{ reference: result.checkout.reference, amountCents: 500_000, redirectUrl: REDIRECT_URL }]);

    const confirmed = await walletRepo.confirmTopUp(result.checkout.reference);
    expect(confirmed).toEqual({ ok: true, userId: "user-1", amountCents: 500_000 });
  });
});
