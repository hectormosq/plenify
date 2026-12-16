import { render, screen } from "@testing-library/react";
import TransactionList from "./transaction-list";
import { Transaction, TransactionType } from "@/app/models/transaction";

jest.mock("@/app/hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({
    categories: {
      "default-id": { name: "default", color: "#651fff" },
      "food-id": { name: "Food", color: "#ff0000" },
    },
  }),
}));

jest.mock("@/app/services", () => ({
  plenifyService: { defaultCategoryId: "default-id" },
}));

const transactionTagged = (id: string, tags: string[]): Transaction => ({
  id,
  description: `Transaction ${id}`,
  date: new Date(2026, 11, 1),
  amount: 10,
  currency: "EUR",
  transactionType: TransactionType.EXPENSE,
  tags,
});

describe("TransactionList", () => {
  it("shows each Transaction's Category", () => {
    render(<TransactionList transactionList={[transactionTagged("t1", ["food-id"])]} />);

    expect(screen.getByText("Food")).toBeTruthy();
  });

  it.each([
    ["an unknown Category id", "missing-id"],
    ["an empty Category id", ""],
    ["no Category id", undefined as unknown as string],
  ])("shows the Default category for a Transaction with %s", (_, tag) => {
    render(<TransactionList transactionList={[transactionTagged("t1", [tag])]} />);

    expect(screen.getByText("Transaction t1")).toBeTruthy();
    expect(screen.getByText("default")).toBeTruthy();
  });

});
