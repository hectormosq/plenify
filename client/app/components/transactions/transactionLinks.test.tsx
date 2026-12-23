import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { Transaction, TransactionType } from "@app/models/transaction";
import CompactTransactionList from "./CompactTransactionList";
import TransactionList from "./transaction-list";

jest.mock("@app/services", () => ({ plenifyService: {} }));
jest.mock("@app/hooks/usePlenifyState", () => ({ usePlenifyState: () => ({ categories: {} }) }));

const transaction = (id: string, description: string): Transaction => ({
  id,
  description,
  date: new Date(2026, 2, 10),
  amount: 2.5,
  transactionType: TransactionType.EXPENSE,
  tags: [],
});

const transactions = [transaction("coffee", "Coffee corner"), transaction("blank", " ")];

describe.each([
  ["Transaction list", TransactionList],
  ["Overview's compact list", CompactTransactionList],
])("the %s", (_, List) => {
  it("links each description to the Transaction's page", () => {
    render(<List transactionList={transactions} />);

    expect(screen.getByRole("link", { name: "Coffee corner" })).toHaveAttribute("href", "/transaction/coffee");
    expect(screen.getByRole("link", { name: "No description" })).toHaveAttribute("href", "/transaction/blank");
  });
});

it("keeps the Edit link in the Transaction list", () => {
  render(<TransactionList transactionList={transactions.slice(0, 1)} />);

  expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/admin/add/coffee");
});
