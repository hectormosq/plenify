/**
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import TransactionRowCard from "./TransactionRowCard";
import { Transaction, TransactionMark, TransactionType } from "@/app/models/transaction";

jest.mock("@/app/services", () => ({ plenifyService: { defaultCategoryId: "uncategorized" } }));
jest.mock("@app/services", () => ({ plenifyService: { defaultCategoryId: "uncategorized" } }));
jest.mock("@/app/services/accounts", () => ({ accountName: () => "Main account" }));
jest.mock("@/app/components/categories/CategorySelector", () => () => null);
jest.mock("@/app/hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({
    categories: {
      food: { name: "Food", color: "#43a047" },
      uncategorized: { name: "Uncategorized", color: "#9e9e9e" },
    },
  }),
}));

const transaction = (tags: string[]) =>
  ({
    description: "Invented market",
    tags,
    date: new Date("2026-01-15T12:00:00Z"),
    amount: 12.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
  }) as unknown as Transaction;

const chipOf = (name: string) => screen.getByText(name).closest(".MuiChip-root");

describe("TransactionRowCard read-only Categories", () => {
  it("shows each Category as its tag, not as a filled chip in the Category's color", () => {
    render(<TransactionRowCard transaction={transaction(["food"])} />);

    expect(chipOf("Food")).toHaveClass("MuiChip-outlined");
    expect(chipOf("Food")).not.toHaveStyle({ backgroundColor: "#43a047" });
  });

  it("shows a Category that no longer exists as the Default category", () => {
    render(<TransactionRowCard transaction={transaction(["gone"])} />);

    expect(chipOf("Uncategorized")).toHaveClass("MuiChip-outlined");
  });
});

describe("TransactionRowCard of a row linked to a reimbursed Transaction", () => {
  it("keeps its mark and linked parts as they are", () => {
    render(
      <TransactionRowCard
        transaction={transaction(["food"])}
        actions
        mark={TransactionMark.EXCLUDED}
        lockedParts={new Set([""])}
      />
    );

    expect(screen.getByRole("button", { name: "Excluded" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Split" })).toBeDisabled();
    expect(screen.getByText(/Undo the reimbursement to change/)).toBeInTheDocument();
  });
});
