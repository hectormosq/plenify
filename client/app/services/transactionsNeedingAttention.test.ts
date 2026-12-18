/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import {
  deleteTransactions,
  filterTransactionsNeedingAttention,
  listTransactionsNeedingAttention,
  moveTransactionsToAccount,
  NO_ATTENTION_FILTER,
  setTransactionsDate,
  storedRecordHints,
} from "./transactionsNeedingAttention";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const healthy = {
  accountId: "main",
  date: new Date("2026-01-10T00:00:00").getTime(),
  description: "Groceries",
  notes: "",
  amount: 10,
  currency: "EUR",
  transactionType: "EXPENSE",
  sample: false,
  createdTs: 1,
};

function serviceWithProblems() {
  const service = new PlenifyService();
  service.store.setTable(Tables.accounts, {
    main: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
    savings: { name: "Savings", kind: "Savings", currency: "EUR", sample: false, createdTs: 1 },
  });
  service.store.setTable(Tables.categories, { food: { name: "Food", color: "#f00" } });
  service.store.setTable(Tables.transactions, {
    healthy,
    undated: { ...healthy, accountId: "savings", date: undefined as unknown as number, description: "Interest earnedÂ" },
    noAmount: { ...healthy, amount: undefined as unknown as number, description: "Refund" },
    blank: { ...healthy, description: "  " },
    lowercase: { ...healthy, transactionType: "expense" },
    legacy: { ...healthy, accountId: undefined as unknown as string, account: "Card", date: undefined as unknown as number },
    sampleUndated: { ...healthy, sample: true, date: undefined as unknown as number },
  });
  service.store.setTable(Tables.transactionCategories, {
    "tc-undated": { transaction: "undated", category: "food" },
  });
  service.store.setTable(Tables.sourceRecords, {
    "sr-noAmount": { source: "demo", transaction: "noAmount", entryReference: "ref-1" },
  });
  return service;
}

const ids = (list: { id: string }[]) => list.map(({ id }) => id).sort();

describe("listTransactionsNeedingAttention", () => {
  it("lists every non-sample Transaction missing a valid date, amount, description or known type, with its problems", () => {
    const service = serviceWithProblems();

    const transactions = listTransactionsNeedingAttention(service);

    expect(ids(transactions)).toEqual(["blank", "legacy", "lowercase", "noAmount", "undated"]);
    expect(Object.fromEntries(transactions.map((t) => [t.id, t.problems]))).toEqual({
      undated: ["No valid date"],
      noAmount: ["No valid amount"],
      blank: ["No description"],
      lowercase: ["Unknown type"],
      legacy: ["No valid date"],
    });
  });

  it("keeps the stored cells as they are, with the Account name, Categories and Source records", () => {
    const service = serviceWithProblems();

    const transactions = listTransactionsNeedingAttention(service);
    const undated = transactions.find((t) => t.id === "undated")!;
    const noAmount = transactions.find((t) => t.id === "noAmount")!;
    const legacy = transactions.find((t) => t.id === "legacy")!;

    expect(undated.cells.date).toBeUndefined();
    expect(undated.accountName).toBe("Savings");
    expect(undated.categories).toEqual(["Food"]);
    expect(noAmount.sourceRecords).toEqual([
      {
        id: "sr-noAmount",
        cells: expect.objectContaining({ source: "demo", transaction: "noAmount", entryReference: "ref-1" }),
      },
    ]);
    expect(legacy.accountName).toBe("Card (not in an Account)");
  });
});

describe("filterTransactionsNeedingAttention", () => {
  it("narrows by Account, problem and description", () => {
    const transactions = listTransactionsNeedingAttention(serviceWithProblems());

    expect(ids(filterTransactionsNeedingAttention(transactions, { ...NO_ATTENTION_FILTER, account: "Savings" }))).toEqual([
      "undated",
    ]);
    expect(
      ids(filterTransactionsNeedingAttention(transactions, { ...NO_ATTENTION_FILTER, problem: "No valid date" }))
    ).toEqual(["legacy", "undated"]);
    expect(ids(filterTransactionsNeedingAttention(transactions, { ...NO_ATTENTION_FILTER, search: "refund" }))).toEqual([
      "noAmount",
    ]);
  });
});

describe("bulk actions", () => {
  it("sets the same date on every chosen Transaction, so they leave the list", () => {
    const service = serviceWithProblems();

    setTransactionsDate(service, ["undated", "legacy"], new Date("2025-07-01T00:00:00"));

    expect(service.store.getCell(Tables.transactions, "undated", "date")).toBe(new Date("2025-07-01T00:00:00").getTime());
    expect(ids(listTransactionsNeedingAttention(service))).toEqual(["blank", "lowercase", "noAmount"]);
  });

  it("sets no date when the date is invalid", () => {
    const service = serviceWithProblems();

    expect(setTransactionsDate(service, ["undated"], new Date(NaN))).toBe(0);
    expect(service.store.getCell(Tables.transactions, "undated", "date")).toBeUndefined();
  });

  it("moves the chosen Transactions to an existing Account, dropping the typed account", () => {
    const service = serviceWithProblems();

    expect(moveTransactionsToAccount(service, ["legacy", "noAmount"], "savings")).toBe(2);
    expect(service.store.getRow(Tables.transactions, "legacy")).toEqual(
      expect.objectContaining({ accountId: "savings" })
    );
    expect(service.store.getCell(Tables.transactions, "legacy", "account")).toBeUndefined();
    expect(moveTransactionsToAccount(service, ["blank"], "missing-account")).toBe(0);
  });

  it("deletes the chosen Transactions with their Categories and leaves the rest", () => {
    const service = serviceWithProblems();

    deleteTransactions(service, ["undated", "legacy"]);

    expect(service.store.hasRow(Tables.transactions, "undated")).toBe(false);
    expect(service.store.hasRow(Tables.transactions, "legacy")).toBe(false);
    expect(service.store.hasRow(Tables.transactions, "healthy")).toBe(true);
    expect(service.store.getTable(Tables.transactionCategories)).toEqual({});
  });
});

describe("storedRecordHints", () => {
  it("explains a missing date, a mis-decoded description and an unknown type", () => {
    expect(
      storedRecordHints({ description: "From SavingsÂ Plus", transactionType: "expense" })
    ).toEqual([
      "No date was stored: the file's date couldn't be read when it was uploaded.",
      "The description has Â or Ã: the file was read as Latin-1 instead of UTF-8.",
      'The type "expense" is neither INCOME nor EXPENSE.',
    ]);
    expect(storedRecordHints(healthy)).toEqual([]);
  });
});
