import { credit, debit } from "./user";

describe("debit", () => {
  it("subtracts the amount from the balance", () => {
    expect(debit(50_000, 4_500)).toBe(45_500);
  });

  it("never leaves the balance negative even if the amount exceeds it", () => {
    expect(debit(100, 4_500)).toBe(0);
  });

  it("leaves the balance unchanged when debiting zero", () => {
    expect(debit(50_000, 0)).toBe(50_000);
  });
});

describe("credit", () => {
  it("adds the amount to the balance", () => {
    expect(credit(50_000, 4_500)).toBe(54_500);
  });

  it("leaves the balance unchanged when crediting zero", () => {
    expect(credit(50_000, 0)).toBe(50_000);
  });
});
