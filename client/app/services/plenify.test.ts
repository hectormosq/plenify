/**
 * @jest-environment node
 */
import PlenifyService from "./plenify";
import { DATA_VERSION } from "./dataVersion";
import { TransactionType } from "../models/transaction";
import { currency } from "../models/currencies";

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

const backupOf = (tables: object) => JSON.stringify([tables, { dataVersion: DATA_VERSION }]);

describe("PlenifyService backup restore", () => {
  it("restores a backup made before the bank tables existed", async () => {
    const service = new PlenifyService();

    await service.importDb(JSON.stringify([originalTables, {}]), { olderVersionConfirmed: true });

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

describe("Transactions with missing cells in a month", () => {
  const validRow = { ...originalTables.transactions.t1, accountId: "a1", transactionType: TransactionType.EXPENSE };

  it("builds a Transaction missing its amount, description, currency and type without throwing", async () => {
    const service = new PlenifyService();
    await service.importDb(
      backupOf({ ...originalTables, transactions: { t1: validRow, bare: { date: validRow.date, accountId: "a1" } } })
    );

    const { ALL } = service.getTransactionsByRangeDate("2025-11-01T00:00:00", "2025-12-31T23:59:59");

    expect(ALL.find((t) => t.id === "bare")).toEqual(
      expect.objectContaining({ description: "", amount: NaN, currency: "EUR", transactionType: "" })
    );
  });

  it("gives a Transaction without Categories an empty list of them", async () => {
    const service = new PlenifyService();
    await service.importDb(backupOf({ ...originalTables, transactions: { uncategorized: validRow } }));

    const { ALL } = service.getTransactionsByRangeDate("2025-11-01T00:00:00", "2025-12-31T23:59:59");

    expect(ALL.map((t) => t.tags)).toEqual([[]]);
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

describe("Editing a Transaction", () => {
  const stored = {
    ...originalTables.transactions.t1,
    transactionType: "EXPENSE",
    currency: "USD",
    notes: "Split with a friend",
    sample: true,
  };
  const withoutLegacyAccount = Object.fromEntries(Object.entries(stored).filter(([cell]) => cell !== "account"));
  const inAnAccount = { ...withoutLegacyAccount, accountId: "a1" };

  async function serviceWith(t1: object) {
    const service = new PlenifyService();
    service.defaultCategoryId = "c_default";
    service.categoryList = { c_default: { name: "Others", color: "#999999" } };
    await service.importDb(
      backupOf({
        ...originalTables,
        transactions: { t1 },
        categories: { ...originalTables.categories, c2: { name: "Home", color: "#00ff00" } },
        accounts: {
          a1: { name: "Main", kind: "Current", currency: "EUR", sample: false, createdTs: 1 },
          travel: { name: "Travel", kind: "Current", currency: "GBP", sample: false, createdTs: 1 },
        },
      })
    );
    return service;
  }

  const storedTransactions = (service: PlenifyService) => JSON.parse(service.exportDb())[0].transactions;
  const categoriesOf = (service: PlenifyService) =>
    Object.values<{ transaction: string; category: string }>(JSON.parse(service.exportDb())[0].transactionCategories)
      .filter(({ transaction }) => transaction === "t1")
      .map(({ category }) => category);

  it("changes only the given fields", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", description: "Weekly groceries", date: new Date(1764633600000) });

    expect(storedTransactions(service)).toEqual({
      t1: { ...inAnAccount, description: "Weekly groceries", date: 1764633600000 },
    });
  });

  it("treats a field given as undefined as left out", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", notes: undefined, amount: undefined, tags: undefined });

    expect(storedTransactions(service)).toEqual({ t1: inAnAccount });
    expect(categoriesOf(service)).toEqual(["c1"]);
  });

  it("clears the notes when they are given empty", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", notes: "" });

    expect(storedTransactions(service).t1.notes).toBe("");
  });

  it("keeps the creation time and Sample data mark even when the caller carries other values", async () => {
    const service = await serviceWith(inAnAccount);
    const fullTransaction = { ...service.getTransaction("t1")!, id: "t1", createdTs: 5, sample: false };

    service.updateTransaction(fullTransaction);

    expect(storedTransactions(service)).toEqual({ t1: inAnAccount });
  });

  it("keeps the legacy account until the Transaction gets an Account", async () => {
    const service = await serviceWith(stored);

    service.updateTransaction({ id: "t1", amount: 50 });
    expect(storedTransactions(service)).toEqual({ t1: { ...stored, amount: 50 } });

    service.updateTransaction({ id: "t1", accountId: "a1" });
    expect(storedTransactions(service).t1).toEqual({ ...inAnAccount, amount: 50, currency: "EUR" });
  });

  it("takes the currency of the Account it moves to, unless a currency is given", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", accountId: "travel" });
    expect(storedTransactions(service).t1).toMatchObject({ accountId: "travel", currency: "GBP" });

    service.updateTransaction({ id: "t1", accountId: "a1", currency: "USD" as currency });
    expect(storedTransactions(service).t1).toMatchObject({ accountId: "a1", currency: "USD" as currency });
  });

  it("replaces the categories when they are given", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", tags: ["c2"] });

    expect(categoriesOf(service)).toEqual(["c2"]);
  });

  it("falls back to the Default category when the given categories are empty", async () => {
    const service = await serviceWith(inAnAccount);

    service.updateTransaction({ id: "t1", tags: [] });

    expect(categoriesOf(service)).toEqual(["c_default"]);
  });

  it("marks the data as changed", async () => {
    const service = await serviceWith(inAnAccount);
    service.setSetting("lastUpdated", 1);

    service.updateTransaction({ id: "t1", amount: 50 });

    expect(service.getSetting("lastUpdated")).toBeGreaterThan(1);
  });

  it("fails on a Transaction that doesn't exist, without creating it", async () => {
    const service = await serviceWith(inAnAccount);

    expect(() => service.updateTransaction({ id: "gone", amount: 50, tags: ["c1"] })).toThrow(
      "Transaction gone doesn't exist"
    );

    expect(Object.keys(storedTransactions(service))).toEqual(["t1"]);
  });
});
