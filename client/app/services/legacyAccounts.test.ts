/**
 * @jest-environment node
 */
import "fake-indexeddb/auto";
import PlenifyService, { Tables } from "./plenify";
import {
  assignLegacyAccounts,
  countLegacyAccountTransactions,
  deleteLegacyAccountTransactions,
  legacyAccountId,
  listLegacyAccountGroups,
  listLegacyAccountTransactions,
  restoreBackup,
} from "./legacyAccounts";

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, { c_default: { name: "Otros", color: "#999" } });
  service.defaultCategoryId = "c_default";
  return service;
}

function legacyTransaction(
  service: PlenifyService,
  id: string,
  over: {
    account?: string;
    date?: string | null;
    currency?: string;
    sample?: boolean;
    amount?: number;
    description?: string;
  } = {}
) {
  service.store.setRow(Tables.transactions, id, {
    ...(over.account !== undefined ? { account: over.account } : {}),
    ...(over.date !== null ? { date: new Date(over.date ?? "2026-01-10T00:00:00").getTime() } : {}),
    description: over.description ?? `Transaction ${id}`,
    notes: "",
    amount: over.amount ?? 10,
    currency: over.currency ?? "EUR",
    transactionType: "EXPENSE",
    sample: over.sample ?? false,
    createdTs: 1,
  });
  service.store.setRow(Tables.transactionCategories, `tc-${id}`, { transaction: id, category: "c_default" });
}

describe("listLegacyAccountGroups", () => {
  it("groups free-text values trimmed and case-insensitively, naming each group by its most frequent spelling", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Visa", date: "2026-01-05T00:00:00", currency: "USD" });
    legacyTransaction(service, "t2", { account: " visa", date: "2026-03-20T00:00:00", currency: "USD" });
    legacyTransaction(service, "t3", { account: "Visa", date: "2026-02-01T00:00:00", currency: "EUR" });
    legacyTransaction(service, "t4", { date: "2026-04-01T00:00:00" });
    legacyTransaction(service, "t5", { account: "", date: "2026-04-03T00:00:00" });

    expect(listLegacyAccountGroups(service)).toEqual([
      {
        value: "visa",
        name: "Visa",
        count: 3,
        withoutDate: 0,
        from: new Date("2026-01-05T00:00:00"),
        to: new Date("2026-03-20T00:00:00"),
        currency: "USD",
      },
      {
        value: "",
        name: "Unassigned",
        count: 2,
        withoutDate: 0,
        from: new Date("2026-04-01T00:00:00"),
        to: new Date("2026-04-03T00:00:00"),
        currency: "EUR",
      },
    ]);
  });
});

const tables = (service: PlenifyService) => JSON.parse(service.exportDb())[0];
const totals = (service: PlenifyService) => {
  const { EXPENSE, INCOME } = service.getTransactionsByRangeDate("2026-01-01T00:00:00", "2026-12-31T23:59:59");
  const sum = (list: { amount: number }[]) => list.reduce((total, t) => total + t.amount, 0);
  return { expense: sum(EXPENSE), income: sum(INCOME) };
};

describe("assignLegacyAccounts", () => {
  it("creates the new Accounts and moves every Transaction of each group into its target, dropping the free text", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Visa", amount: 5 });
    legacyTransaction(service, "t2", { account: " visa", amount: 7 });
    legacyTransaction(service, "t3", { amount: 11 });
    const before = totals(service);

    assignLegacyAccounts(
      service,
      {
        visa: { action: "create", name: "Visa card", kind: "Card", currency: "USD" },
        "": { action: "create", name: "Cash", kind: "Cash", currency: "EUR" },
      },
      1000
    );

    const { accounts, transactions } = tables(service);
    expect(Object.values(accounts)).toEqual([
      { name: "Visa card", kind: "Card", currency: "USD", sample: false, createdTs: 1000 },
      { name: "Cash", kind: "Cash", currency: "EUR", sample: false, createdTs: 1000 },
    ]);
    const visaId = Object.keys(accounts).find((id) => accounts[id].name === "Visa card");
    const cashId = Object.keys(accounts).find((id) => accounts[id].name === "Cash");
    expect(transactions.t1.accountId).toBe(visaId);
    expect(transactions.t2.accountId).toBe(visaId);
    expect(transactions.t3.accountId).toBe(cashId);
    expect(Object.values(transactions).some((t) => "account" in (t as object))).toBe(false);
    expect(listLegacyAccountGroups(service)).toEqual([]);
    expect(totals(service)).toEqual(before);
  });

  it("moves a group into an existing Account, such as one created by bank sync", () => {
    const service = makeService();
    service.store.setRow(Tables.accounts, "bank-account", { name: "Everyday", kind: "Current", currency: "EUR", sample: false, createdTs: 1 });
    legacyTransaction(service, "t1", { account: "Main" });

    assignLegacyAccounts(service, { main: { action: "addTo", accountId: "bank-account" } });

    expect(tables(service).transactions.t1.accountId).toBe("bank-account");
    expect(Object.keys(tables(service).accounts)).toEqual(["bank-account"]);
  });

  it("never lists or reassigns Sample data", () => {
    const service = makeService();
    legacyTransaction(service, "sample-1", { account: "Visa", sample: true });

    expect(listLegacyAccountGroups(service)).toEqual([]);
    assignLegacyAccounts(service, { visa: { action: "create", name: "Visa", kind: "Card", currency: "EUR" } });

    expect(tables(service).transactions["sample-1"]).toEqual(expect.objectContaining({ account: "Visa" }));
    expect(tables(service).transactions["sample-1"].accountId).toBeUndefined();
  });

  it("lets one group join the Account just created for another, one group at a time", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Card - main" });
    legacyTransaction(service, "t2", { account: "Card main" });

    assignLegacyAccounts(service, { "card - main": { action: "create", name: "Main card", kind: "Card", currency: "EUR" } });
    expect(listLegacyAccountGroups(service).map((group) => group.value)).toEqual(["card main"]);
    assignLegacyAccounts(service, { "card main": { action: "addTo", accountId: legacyAccountId("card - main") } });

    const { accounts, transactions } = tables(service);
    expect(Object.keys(accounts)).toEqual([legacyAccountId("card - main")]);
    expect(transactions.t2.accountId).toBe(transactions.t1.accountId);
    expect(listLegacyAccountGroups(service)).toEqual([]);
  });

  it("creates an Account only once for the same value", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Visa" });
    assignLegacyAccounts(service, { visa: { action: "create", name: "Visa", kind: "Card", currency: "EUR" } });
    legacyTransaction(service, "t2", { account: "VISA" });

    assignLegacyAccounts(service, { visa: { action: "create", name: "Visa", kind: "Card", currency: "EUR" } });

    const { accounts, transactions } = tables(service);
    expect(Object.keys(accounts)).toHaveLength(1);
    expect(transactions.t2.accountId).toBe(transactions.t1.accountId);
  });
});

describe("restoring a Backup made before Accounts", () => {
  const olderBackup = (extra: Record<string, object> = {}) =>
    JSON.stringify([
      {
        transactions: {
          t1: { date: 1767999600000, account: "Visa", description: "Lunch", notes: "", amount: 12, currency: "EUR", transactionType: "EXPENSE", createdTs: 1 },
          t2: { date: 1767999600000, account: "", description: "Taxi", notes: "", amount: 20, currency: "EUR", transactionType: "EXPENSE", createdTs: 1 },
          ...extra,
        },
        categories: { c_default: { name: "Otros", color: "#999" } },
        transactionCategories: { tc1: { transaction: "t1", category: "c_default" } },
      },
      {},
    ]);

  it("reassigns values already set up without creating Accounts twice, and lists only values never seen", async () => {
    const service = makeService();
    await restoreBackup(service, olderBackup(), { olderVersionConfirmed: true });
    assignLegacyAccounts(service, {
      visa: { action: "create", name: "Visa", kind: "Card", currency: "EUR" },
      "": { action: "create", name: "Wallet", kind: "Cash", currency: "EUR" },
    });
    const reloaded = makeService();
    await restoreBackup(reloaded, service.exportDb());

    await restoreBackup(
      reloaded,
      olderBackup({
        t3: { date: 1767999600000, account: "Amex", description: "Hotel", notes: "", amount: 90, currency: "EUR", transactionType: "EXPENSE", createdTs: 1 },
      }),
      { olderVersionConfirmed: true }
    );

    const { accounts, transactions } = tables(reloaded);
    expect(Object.values(accounts).map((a) => (a as { name: string }).name).sort()).toEqual(["Visa", "Wallet"]);
    expect(transactions.t1.accountId).toBe(legacyAccountId("visa"));
    expect(transactions.t2.accountId).toBe(legacyAccountId(""));
    expect(transactions.t1.account).toBeUndefined();
    expect(listLegacyAccountGroups(reloaded).map((g) => g.name)).toEqual(["Amex"]);
  });
});

describe("Transactions without a valid date", () => {
  it("are counted apart and left out of the group's date range", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Visa", date: "2026-02-01T00:00:00" });
    legacyTransaction(service, "t2", { account: "Visa", date: "2026-03-01T00:00:00" });
    service.store.delCell(Tables.transactions, "t2", "date");

    expect(listLegacyAccountGroups(service)).toEqual([
      expect.objectContaining({
        value: "visa",
        count: 2,
        withoutDate: 1,
        from: new Date("2026-02-01T00:00:00"),
        to: new Date("2026-02-01T00:00:00"),
      }),
    ]);
  });

  it("leave a group with no valid date without a date range", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { account: "Visa" });
    service.store.delCell(Tables.transactions, "t1", "date");

    const [group] = listLegacyAccountGroups(service);
    expect(group.withoutDate).toBe(1);
    expect(group.from).toBeUndefined();
    expect(group.to).toBeUndefined();
  });
});

describe("listLegacyAccountTransactions", () => {
  it("previews a group's Transactions newest first, a page at a time, with those without a valid date last", () => {
    const service = makeService();
    legacyTransaction(service, "jan", { account: "Visa", date: "2026-01-10T00:00:00", amount: 1 });
    legacyTransaction(service, "mar", { account: " visa", date: "2026-03-10T00:00:00", amount: 3 });
    legacyTransaction(service, "feb", { account: "VISA", date: "2026-02-10T00:00:00", amount: 2 });
    legacyTransaction(service, "nodate", { account: "Visa", amount: 4 });
    service.store.delCell(Tables.transactions, "nodate", "date");
    legacyTransaction(service, "other", { account: "Cash" });
    legacyTransaction(service, "sample", { account: "Visa", sample: true });

    const firstPage = listLegacyAccountTransactions(service, "visa", 0, 2);
    const secondPage = listLegacyAccountTransactions(service, "visa", 2, 2);

    expect(firstPage.map((t) => t.id)).toEqual(["mar", "feb"]);
    expect(secondPage.map((t) => t.id)).toEqual(["jan", "nodate"]);
    expect(firstPage[0]).toEqual(
      expect.objectContaining({ description: "Transaction mar", amount: 3, currency: "EUR", transactionType: "EXPENSE" })
    );
    expect(secondPage[1].date).toBeUndefined();
  });

  it("says which of them are marked", () => {
    const service = makeService();
    legacyTransaction(service, "marked", { account: "Visa" });
    service.store.setCell(Tables.transactions, "marked", "mark", "EXCLUDED");

    expect(listLegacyAccountTransactions(service, "visa", 0, 1)[0].mark).toBe("EXCLUDED");
  });
});

describe("filtering a group's Transactions", () => {
  function groupWithUndatedRows() {
    const service = makeService();
    legacyTransaction(service, "dated-interest", { account: "Savings", description: "Interest earned" });
    legacyTransaction(service, "undated-interest", { account: "Savings", date: null, description: "Interest earned" });
    legacyTransaction(service, "undated-transfer", { account: "Savings", date: null, description: "To Pocket" });
    legacyTransaction(service, "other-group", { account: "Cash", date: null, description: "Interest earned" });
    return service;
  }

  const idsOf = (list: { id: string }[]) => list.map(({ id }) => id).sort();

  it("lists only the Transactions without a valid date when asked", () => {
    const service = groupWithUndatedRows();

    const undated = listLegacyAccountTransactions(service, "savings", 0, 10, { withoutDateOnly: true });

    expect(idsOf(undated)).toEqual(["undated-interest", "undated-transfer"]);
    expect(countLegacyAccountTransactions(service, "savings", { withoutDateOnly: true })).toBe(2);
    expect(countLegacyAccountTransactions(service, "savings")).toBe(3);
  });

  it("searches descriptions ignoring case, accents and repeated spaces", () => {
    const service = groupWithUndatedRows();
    legacyTransaction(service, "accented", { account: "Savings", description: "Café  Central" });

    expect(idsOf(listLegacyAccountTransactions(service, "savings", 0, 10, { search: "INTEREST" }))).toEqual([
      "dated-interest",
      "undated-interest",
    ]);
    expect(idsOf(listLegacyAccountTransactions(service, "savings", 0, 10, { search: "cafe central" }))).toEqual([
      "accented",
    ]);
    expect(
      idsOf(listLegacyAccountTransactions(service, "savings", 0, 10, { withoutDateOnly: true, search: "interest" }))
    ).toEqual(["undated-interest"]);
  });

  it("deletes only the filtered Transactions of the group, with their Categories", () => {
    const service = groupWithUndatedRows();

    const deleted = deleteLegacyAccountTransactions(service, "savings", { withoutDateOnly: true });

    expect(deleted).toBe(2);
    expect(Object.keys(tables(service).transactions).sort()).toEqual(["dated-interest", "other-group"]);
    expect(Object.values(tables(service).transactionCategories).map((row) => (row as { transaction: string }).transaction).sort()).toEqual([
      "dated-interest",
      "other-group",
    ]);
    expect(listLegacyAccountGroups(service).find((group) => group.value === "savings")).toEqual(
      expect.objectContaining({ count: 1, withoutDate: 0 })
    );
  });

  it("deletes nothing when no filter is set, so a whole group is never deleted by mistake", () => {
    const service = groupWithUndatedRows();

    expect(deleteLegacyAccountTransactions(service, "savings", { withoutDateOnly: false, search: "  " })).toBe(0);
    expect(countLegacyAccountTransactions(service, "savings")).toBe(3);
  });
});
