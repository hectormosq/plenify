import { render, screen } from "@testing-library/react";
import TransactionList from "./transaction-list";
import CompactTransactionList from "./CompactTransactionList";
import { Categories } from "@/app/models/categories";
import { MatchMark, Transaction, TransactionMark, TransactionType } from "@/app/models/transaction";

const storedCategories: Categories = {
  "default-id": { name: "default", color: "#651fff" },
  "food-id": { name: "Food", color: "#ff0000" },
};
let mockCategories: Categories = storedCategories;

jest.mock("@/app/hooks/usePlenifyState", () => ({
  usePlenifyState: () => ({ categories: mockCategories }),
}));

jest.mock("@/app/services", () => ({
  plenifyService: { defaultCategoryId: "default-id" },
}));

const transactionTagged = (id: string, tags: (string | undefined)[]): Transaction => ({
  id,
  description: `Transaction ${id}`,
  date: new Date(2026, 11, 1),
  amount: 10,
  currency: "EUR",
  transactionType: TransactionType.EXPENSE,
  tags: tags as string[],
});

describe("TransactionList", () => {
  beforeEach(() => {
    mockCategories = storedCategories;
  });

  it("shows each Transaction's Category", () => {
    render(<TransactionList transactionList={[transactionTagged("t1", ["food-id"])]} />);

    expect(screen.getByText("Food")).toBeTruthy();
  });

  it.each([
    ["an unknown Category id", "missing-id"],
    ["an empty Category id", ""],
    ["no Category id", undefined],
  ])("shows the Default category for a Transaction with %s", (_, tag) => {
    render(<TransactionList transactionList={[transactionTagged("t1", [tag])]} />);

    expect(screen.getByText("Transaction t1")).toBeTruthy();
    expect(screen.getByText("default")).toBeTruthy();
  });

  it("shows the Transaction without a Category when not even the Default category is loaded", () => {
    mockCategories = {};

    render(<TransactionList transactionList={[transactionTagged("t1", ["food-id"])]} />);

    expect(screen.getByText("Transaction t1")).toBeTruthy();
    expect(screen.queryByText("default")).toBeNull();
  });

  it("shows a Transaction missing its date, amount and description instead of throwing", () => {
    const broken: Transaction = {
      ...transactionTagged("broken", ["food-id"]),
      date: new Date(NaN),
      amount: NaN,
      description: "",
    };

    render(<TransactionList transactionList={[broken]} />);

    expect(screen.getByText("No valid date")).toBeTruthy();
    expect(screen.getByText("No valid amount")).toBeTruthy();
    expect(screen.getByText("No description")).toBeTruthy();
  });

  it.each([
    ["list of Transactions", TransactionList],
    ["compact list of Transactions", CompactTransactionList],
  ])("marks a Possible match and a Match made automatically in the %s, linking to the decision", (_, List) => {
    render(
      <List
        transactionList={[
          { ...transactionTagged("waiting", ["food-id"]), matchMarks: [MatchMark.POSSIBLE_MATCH] },
          { ...transactionTagged("joined", ["food-id"]), matchMarks: [MatchMark.MATCHED_AUTOMATICALLY] },
          transactionTagged("plain", ["food-id"]),
        ]}
      />
    );

    expect(screen.getByRole("link", { name: "Possible match" }).getAttribute("href")).toBe("/transaction-list?match=waiting");
    expect(screen.getByRole("link", { name: "Matched automatically" }).getAttribute("href")).toBe(
      "/transaction-list?match=joined"
    );
    expect(screen.getAllByRole("link", { name: /match/i })).toHaveLength(2);
  });
});

describe("a marked Transaction in a list", () => {
  it.each([
    [TransactionMark.EXCLUDED, "Excluded"],
    [TransactionMark.TRANSFER, "Transfer"],
  ])("says its mark in words: %s", (mark, words) => {
    render(<TransactionList transactionList={[{ ...transactionTagged("t1", ["food-id"]), mark }]} />);

    expect(screen.getByText(words)).toBeTruthy();
  });

  it("says nothing of the one that counts", () => {
    render(<TransactionList transactionList={[transactionTagged("t1", ["food-id"])]} />);

    expect(screen.queryByText(/Excluded|Transfer|Counts/)).toBeNull();
  });
});

describe("a split Transaction in a list", () => {
  const splitDinner: Transaction = {
    ...transactionTagged("t1", ["default-id"]),
    split: [
      { id: "a", amount: 6, categories: ["food-id"], excluded: false },
      { id: "b", amount: 4, categories: ["food-id"], excluded: true },
    ],
  };

  it("is one row saying that it is split and how much of it counts, with the Categories of its parts", () => {
    render(<TransactionList transactionList={[splitDinner]} />);

    expect(screen.getAllByRole("link", { name: "Transaction t1" })).toHaveLength(1);
    expect(screen.getByText(/^Split/).textContent).toMatch(/^Split · \D*6[.,]00\D*counts$/);
    expect(screen.getAllByText("Food")).toHaveLength(1);
    expect(screen.queryByText("default")).toBeNull();
  });

  it("says it is split, and how much of the whole counts, in the overview's month drill-down", () => {
    render(<CompactTransactionList transactionList={[{ ...splitDinner, amount: 3 }]} />);

    expect(screen.getByText(/^Split/).textContent).toMatch(/^Split · \D*6[.,]00\D*counts$/);
  });
});
