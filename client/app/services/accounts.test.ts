/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { assignLegacyAccounts, restoreBackup } from "./legacyAccounts";
import {
  accountsToOffer,
  groupAccountsByBank,
  listAccounts,
  mergeAccounts,
  mergeTargets,
  renameAccount,
  setAccountKind,
} from "./accounts";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, { c_default: { name: "Otros", color: "#999" } });
  service.defaultCategoryId = "c_default";
  return service;
}

function account(
  service: PlenifyService,
  id: string,
  over: { name?: string; kind?: string; currency?: string; sample?: boolean } = {}
) {
  service.store.setRow(Tables.accounts, id, {
    name: over.name ?? id,
    kind: over.kind ?? "Current",
    currency: over.currency ?? "EUR",
    sample: over.sample ?? false,
    createdTs: 1,
  });
}

function transaction(service: PlenifyService, id: string, accountId: string, amount = 10, type = "EXPENSE") {
  service.store.setRow(Tables.transactions, id, {
    accountId,
    date: new Date("2026-01-10T00:00:00").getTime(),
    description: `Transaction ${id}`,
    notes: "",
    amount,
    currency: "EUR",
    transactionType: type,
    sample: false,
    createdTs: 1,
  });
  service.store.setRow(Tables.transactionCategories, `tc-${id}`, { transaction: id, category: "c_default" });
}

const tables = (service: PlenifyService) => JSON.parse(service.exportDb())[0];

describe("renameAccount", () => {
  it("changes the name and keeps the id its Transactions point to", () => {
    const service = makeService();
    account(service, "a", { name: "Visa" });
    transaction(service, "t1", "a");

    renameAccount(service, "a", "  Main card ");

    expect(listAccounts(service)).toEqual([expect.objectContaining({ id: "a", name: "Main card" })]);
    expect(tables(service).transactions.t1.accountId).toBe("a");
  });
});

describe("setAccountKind", () => {
  it("saves a new kind and leaves the currency as it was", () => {
    const service = makeService();
    account(service, "a", { kind: "Current", currency: "USD" });

    setAccountKind(service, "a", "Savings");

    expect(listAccounts(service)).toEqual([expect.objectContaining({ id: "a", kind: "Savings", currency: "USD" })]);
  });
});

const totals = (service: PlenifyService) => {
  const { EXPENSE, INCOME } = service.getTransactionsByRangeDate("2026-01-01T00:00:00", "2026-12-31T23:59:59");
  const sum = (list: { amount: number }[]) => list.reduce((total, t) => total + t.amount, 0);
  return { expense: sum(EXPENSE), income: sum(INCOME), categories: EXPENSE.map((t) => t.tags) };
};

describe("mergeAccounts", () => {
  it("moves every Transaction, Source and recorded free-text value of one Account into another and deletes it", () => {
    const service = makeService();
    account(service, "a");
    account(service, "b");
    transaction(service, "t1", "a", 5);
    transaction(service, "t2", "a", 100, "INCOME");
    transaction(service, "t3", "b", 7);
    service.store.setRow(Tables.sources, "s1", { account: "a", bankAccountId: "bank-1", status: "active" });
    service.store.setRow(Tables.legacyAccounts, "value:visa", { value: "visa", account: "a" });
    const before = totals(service);

    expect(mergeAccounts(service, "a", "b")).toBe(true);

    const { accounts, transactions, sources, legacyAccounts } = tables(service);
    expect(Object.keys(accounts)).toEqual(["b"]);
    expect([transactions.t1.accountId, transactions.t2.accountId, transactions.t3.accountId]).toEqual(["b", "b", "b"]);
    expect(sources.s1.account).toBe("b");
    expect(legacyAccounts["value:visa"].account).toBe("b");
    expect(totals(service)).toEqual(before);
  });
});

describe("a merge that fails partway", () => {
  it("leaves nothing moved and the merged Account in place", () => {
    const service = makeService();
    account(service, "a");
    account(service, "b");
    transaction(service, "t1", "a");
    service.store.setRow(Tables.sources, "s1", { account: "a", bankAccountId: "bank-1", status: "active" });
    const before = JSON.parse(service.exportDb());
    jest.spyOn(service, "updateLastUpdated").mockImplementationOnce(() => {
      throw new Error("write failed");
    });

    expect(() => mergeAccounts(service, "a", "b")).toThrow("write failed");

    expect(JSON.parse(service.exportDb())).toEqual(before);
  });
});

describe("merging only between Accounts alike", () => {
  function accountsOfEveryKind() {
    const service = makeService();
    account(service, "real-eur");
    account(service, "other-real-eur");
    account(service, "real-usd", { currency: "USD" });
    account(service, "sample-eur", { sample: true });
    account(service, "other-sample-eur", { sample: true });
    transaction(service, "t1", "real-eur");
    return service;
  }

  it("offers as targets only other Accounts in the same currency and on the same side of Sample data", () => {
    const service = accountsOfEveryKind();

    expect(mergeTargets(service, "real-eur").map((a) => a.id)).toEqual(["other-real-eur"]);
    expect(mergeTargets(service, "sample-eur").map((a) => a.id)).toEqual(["other-sample-eur"]);
    expect(mergeTargets(service, "real-usd")).toEqual([]);
  });

  it.each([
    ["a Sample data Account", "sample-eur"],
    ["an Account in another currency", "real-usd"],
    ["itself", "real-eur"],
    ["an Account that doesn't exist", "missing"],
  ])("refuses to merge a real Account into %s and changes nothing", (_, intoId) => {
    const service = accountsOfEveryKind();
    const before = service.exportDb();

    expect(mergeAccounts(service, "real-eur", intoId)).toBe(false);

    expect(service.exportDb()).toBe(before);
  });
});

describe("restoring a Backup after a merge", () => {
  it("assigns Transactions whose free-text value went to the merged Account to the Account it was merged into", async () => {
    const service = makeService();
    account(service, "b");
    service.store.setRow(Tables.transactions, "t1", {
      account: "Visa",
      date: new Date("2026-01-10T00:00:00").getTime(),
      description: "Lunch",
      notes: "",
      amount: 12,
      currency: "EUR",
      transactionType: "EXPENSE",
      sample: false,
      createdTs: 1,
    });
    service.store.setRow(Tables.transactionCategories, "tc-t1", { transaction: "t1", category: "c_default" });
    const olderBackup = service.exportDb();
    assignLegacyAccounts(service, { visa: { action: "create", name: "Visa", kind: "Card", currency: "EUR" } });
    const [visaId] = Object.keys(tables(service).accounts).filter((id) => id !== "b");

    mergeAccounts(service, visaId, "b");
    await restoreBackup(service, olderBackup);

    expect(tables(service).transactions.t1.accountId).toBe("b");
    expect(Object.keys(tables(service).accounts)).toEqual(["b"]);
  });
});

describe("groupAccountsByBank", () => {
  it("counts each Account's Transactions and groups Accounts with bank Sources by bank, the rest last", () => {
    const service = makeService();
    account(service, "vault", { name: "Vault", kind: "Savings" });
    account(service, "everyday", { name: "Everyday" });
    account(service, "card", { name: "Card", kind: "Card" });
    account(service, "wallet", { name: "Wallet", kind: "Cash" });
    account(service, "demo", { name: "Demo current", sample: true });
    service.store.setRow(Tables.sources, "s1", { account: "everyday", bankAccountId: "b1", institution: "Bank B" });
    service.store.setRow(Tables.sources, "s2", { account: "vault", bankAccountId: "b2", institution: "Bank B" });
    service.store.setRow(Tables.sources, "s3", { account: "card", bankAccountId: "b3", institution: "Bank A" });
    service.store.setRow(Tables.sources, "s4", { account: "demo", bankAccountId: "b4", institution: "Demo Bank", sample: true });
    transaction(service, "t1", "everyday");
    transaction(service, "t2", "everyday");
    transaction(service, "t3", "wallet");

    const groups = groupAccountsByBank(service).map(({ bank, accounts }) => ({
      bank,
      accounts: accounts.map(({ name, transactionCount, sample }) => ({ name, transactionCount, sample })),
    }));

    expect(groups).toEqual([
      { bank: "Bank A", accounts: [{ name: "Card", transactionCount: 0, sample: false }] },
      {
        bank: "Bank B",
        accounts: [
          { name: "Everyday", transactionCount: 2, sample: false },
          { name: "Vault", transactionCount: 0, sample: false },
        ],
      },
      { bank: "Demo Bank", accounts: [{ name: "Demo current", transactionCount: 0, sample: true }] },
      { bank: undefined, accounts: [{ name: "Wallet", transactionCount: 1, sample: false }] },
    ]);
  });
});

describe("saving a Transaction without a currency", () => {
  it("stores it in its Account's currency", () => {
    const service = makeService();
    account(service, "travel", { currency: "USD" });
    const [id] = Object.keys(
      service.addTransaction({
        accountId: "travel",
        date: new Date("2026-01-10T00:00:00"),
        description: "Taxi",
        amount: 12,
        transactionType: "EXPENSE",
        tags: [],
      } as never)
    );
    expect(service.store.getCell(Tables.transactions, id, "currency")).toBe("USD");
  });

  it("keeps it in its Account's currency when it is edited", () => {
    const service = makeService();
    account(service, "travel", { currency: "USD" });
    transaction(service, "t1", "travel");
    service.updateTransaction({
      id: "t1",
      accountId: "travel",
      date: new Date("2026-01-10T00:00:00"),
      description: "Taxi",
      amount: 12,
      transactionType: "EXPENSE",
      tags: [],
    } as never);
    expect(service.store.getCell(Tables.transactions, "t1", "currency")).toBe("USD");
  });
});

describe("accountsToOffer", () => {
  function service() {
    const plenify = makeService();
    account(plenify, "main");
    account(plenify, "savings");
    account(plenify, "travel", { currency: "USD" });
    account(plenify, "demo", { sample: true });
    return plenify;
  }
  const ids = (accounts: { id: string }[]) => accounts.map((account) => account.id).sort();

  it("offers every Account but Sample data ones when adding", () => {
    expect(ids(accountsToOffer(service()))).toEqual(["main", "savings", "travel"]);
  });

  it("offers only Accounts in the current Account's currency when editing", () => {
    expect(ids(accountsToOffer(service(), "travel"))).toEqual(["travel"]);
    expect(ids(accountsToOffer(service(), "main"))).toEqual(["main", "savings"]);
  });

  it("keeps a Sample data Account that the Transaction already belongs to", () => {
    expect(ids(accountsToOffer(service(), "demo"))).toEqual(["demo", "main", "savings"]);
  });
});
