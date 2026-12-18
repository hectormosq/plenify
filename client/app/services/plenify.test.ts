/**
 * @jest-environment node
 */
import PlenifyService from "./plenify";
import { TransactionType } from "../models/transaction";

// IndexedDB is the external boundary; jsdom has none, so persist in memory.
jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const originalTables = {
  transactions: {
    t1: {
      date: 1764547200000,
      account: "Main account",
      description: "Groceries",
      notes: "",
      amount: 42.5,
      currency: "EUR",
      transactionType: "expense",
      createdTs: 1764547200000,
    },
  },
  categories: { c1: { name: "Food", color: "#ff0000" } },
  transactionCategories: { tc1: { transaction: "t1", category: "c1" } },
};

const backupOf = (tables: object) => JSON.stringify([tables, {}]);

describe("PlenifyService backup restore", () => {
  it("restores a backup made before the bank tables existed", async () => {
    const service = new PlenifyService();

    await service.importDb(backupOf(originalTables));

    const [tables] = JSON.parse(service.exportDb());
    expect(tables.transactions.t1.description).toBe("Groceries");
    expect(tables.transactionCategories.tc1.category).toBe("c1");
  });

  it("still rejects a backup missing one of the original tables", async () => {
    const incomplete = { ...originalTables } as Partial<typeof originalTables>;
    delete incomplete.transactionCategories;
    const service = new PlenifyService();

    await expect(service.importDb(backupOf(incomplete))).rejects.toThrow(
      "Missing required database tables"
    );
  });

  it("round-trips Accounts, Sources and Source records", async () => {
    const withBankTables = {
      ...originalTables,
      transactions: {
        t1: { ...originalTables.transactions.t1, accountId: "a1", sample: false },
      },
      accounts: {
        a1: { name: "Main account", kind: "Current", currency: "EUR", sample: false, createdTs: 1764547200000 },
      },
      sources: {
        s1: {
          account: "a1",
          bankAccountId: "bank-acc-1",
          matchKey: "hash-1",
          connectionId: "conn-1",
          institution: "Demo Bank",
          name: "Current account",
          ibanMasked: "****1234",
          status: "active",
          sample: false,
          cursor: "2026-11-30",
          lastSyncTs: 1764547200000,
        },
      },
      sourceRecords: {
        r1: {
          source: "s1",
          entryReference: "ref-1",
          bookingDate: "2026-11-30",
          valueDate: "2026-11-30",
          amount: -42.5,
          currency: "EUR",
          description: "Groceries",
          counterparty: "Supermarket",
          transaction: "t1",
          dismissed: false,
        },
      },
    };
    const service = new PlenifyService();

    await service.importDb(backupOf(withBankTables));
    const restored = new PlenifyService();
    await restored.importDb(service.exportDb());

    const [tables] = JSON.parse(restored.exportDb());
    expect(tables.accounts).toEqual(withBankTables.accounts);
    expect(tables.sources).toEqual(withBankTables.sources);
    expect(tables.sourceRecords).toEqual(withBankTables.sourceRecords);
    expect(tables.transactions.t1.accountId).toBe("a1");
    expect(tables.transactions.t1.sample).toBe(false);
  });
});

describe("Transactions needing attention", () => {
  const validRow = { ...originalTables.transactions.t1, accountId: "a1", transactionType: TransactionType.EXPENSE };

  it("lists those saved with an invalid date or none, so they can be fixed or deleted", async () => {
    const service = new PlenifyService();
    await service.importDb(
      backupOf({
        ...originalTables,
        transactions: {
          t1: validRow,
          undated: { ...validRow, date: undefined, description: "Lunch" },
        },
      })
    );
    service.addTransaction({
      accountId: "a1",
      date: new Date(NaN),
      description: "Coffee",
      amount: 3,
      transactionType: TransactionType.EXPENSE,
      tags: ["c1"],
    });

    expect(service.getTransactionsNeedingAttention().map((t) => t.description).sort()).toEqual(["Coffee", "Lunch"]);
  });

  it("also lists those missing an amount, a description or a known type, without throwing", async () => {
    const service = new PlenifyService();
    await service.importDb(
      backupOf({
        ...originalTables,
        transactions: {
          t1: validRow,
          noAmount: { ...validRow, amount: undefined, description: "No amount" },
          blankDescription: { ...validRow, description: "  " },
          unknownType: { ...validRow, transactionType: "expense", description: "Unknown type" },
          bare: { date: validRow.date, accountId: "a1" },
        },
      })
    );

    const needingAttention = service.getTransactionsNeedingAttention();

    expect(needingAttention.map((t) => t.id).sort()).toEqual(["bare", "blankDescription", "noAmount", "unknownType"]);
    expect(needingAttention.find((t) => t.id === "bare")).toEqual(
      expect.objectContaining({ description: "", amount: NaN, currency: "EUR", transactionType: "" })
    );
  });

  it("keeps a Transaction of unknown type out of Income and Expense in a month", async () => {
    const service = new PlenifyService();
    await service.importDb(
      backupOf({
        ...originalTables,
        transactions: { t1: validRow, unknownType: { ...validRow, transactionType: "expense" } },
      })
    );

    const { EXPENSE, INCOME, ALL } = service.getTransactionsByRangeDate("2025-11-01T00:00:00", "2025-12-31T23:59:59");

    expect(EXPENSE.map((t) => t.id)).toEqual(["t1"]);
    expect(INCOME).toEqual([]);
    expect(ALL.map((t) => t.id).sort()).toEqual(["t1", "unknownType"]);
  });
});
