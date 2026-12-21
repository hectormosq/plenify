import { signedAmount, TransactionType } from "./transaction";

describe("The signed amount of a Transaction", () => {
  it("is negative for an expense", () => {
    expect(signedAmount(11.5, TransactionType.EXPENSE)).toBe(-11.5);
  });

  it("stays negative for an expense whose amount already carries the sign", () => {
    expect(signedAmount(-11.5, TransactionType.EXPENSE)).toBe(-11.5);
  });

  it("is the amount itself for an income", () => {
    expect(signedAmount(11.5, TransactionType.INCOME)).toBe(11.5);
  });
});
