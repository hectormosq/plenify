/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction, recordLegacyTransactions } from "./sourceRecords";
import { restoreBackup } from "./legacyAccounts";
import { TransactionType } from "../models/transaction";
import { SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999" } });
  service.defaultCategoryId = "c_default";
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  return service;
}

const DAY = new Date(2026, 0, 15).getTime();

function storedTransaction(service: PlenifyService, id: string, over: Record<string, string | number | boolean> = {}) {
  service.store.setRow(Tables.transactions, id, {
    accountId: "a1",
    date: DAY,
    description: "Coffee",
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    ...over,
  });
}

const recordsOf = (service: PlenifyService, transactionId: string) =>
  Object.values(service.store.getTable(Tables.sourceRecords)).filter(
    (record) => record.transaction === transactionId && record.dismissed !== true
  );

describe("Legacy records for Transactions recorded before Sources", () => {
  it("gives every Transaction without a Source record exactly one Legacy record, with what it holds", () => {
    const service = makeService();
    storedTransaction(service, "t1");
    storedTransaction(service, "t2", { amount: 1200, transactionType: TransactionType.INCOME, description: "Salary" });

    expect(recordLegacyTransactions(service)).toBe(2);

    expect(recordsOf(service, "t1")).toEqual([
      expect.objectContaining({
        kind: SourceRecordKind.LEGACY,
        date: "2026-01-15",
        amount: -2.5,
        currency: "EUR",
        description: "Coffee",
      }),
    ]);
    expect(recordsOf(service, "t2")).toEqual([expect.objectContaining({ kind: SourceRecordKind.LEGACY, amount: 1200 })]);
  });

  it("leaves the Transactions and their totals unchanged", () => {
    const service = makeService();
    storedTransaction(service, "t1");
    storedTransaction(service, "t2", { amount: 1200, transactionType: TransactionType.INCOME });
    const before = service.store.getTable(Tables.transactions);

    recordLegacyTransactions(service);

    expect(service.store.getTable(Tables.transactions)).toEqual(before);
  });

  it("adds nothing when run again", () => {
    const service = makeService();
    storedTransaction(service, "t1");
    recordLegacyTransactions(service);

    expect(recordLegacyTransactions(service)).toBe(0);
    expect(recordsOf(service, "t1")).toHaveLength(1);
  });

  it("gives no Legacy record to a Transaction that has a Bank record, and marks that record as Bank", () => {
    const service = makeService();
    storedTransaction(service, "t1");
    service.store.setRow(Tables.sourceRecords, "r1", {
      source: "s1",
      entryReference: "ref-1",
      amount: -2.5,
      transaction: "t1",
      dismissed: false,
    });

    recordLegacyTransactions(service);

    expect(recordsOf(service, "t1")).toEqual([expect.objectContaining({ kind: SourceRecordKind.BANK, entryReference: "ref-1" })]);
  });

  it("gives Sample data its record and keeps it Sample", () => {
    const service = makeService();
    storedTransaction(service, "demo", { sample: true });

    recordLegacyTransactions(service);

    expect(recordsOf(service, "demo")).toEqual([expect.objectContaining({ kind: SourceRecordKind.LEGACY })]);
    expect(service.store.getCell(Tables.transactions, "demo", "sample")).toBe(true);
  });

  it("gives Legacy records to the Transactions of an older Backup once it is restored", async () => {
    const service = makeService();
    const olderBackup = JSON.stringify([
      {
        transactions: {
          t1: {
            date: DAY,
            account: "Main account",
            description: "Groceries",
            notes: "",
            amount: 42.5,
            currency: "EUR",
            transactionType: TransactionType.EXPENSE,
            createdTs: DAY,
          },
        },
        categories: { c1: { name: "Food", color: "#ff0000" } },
        transactionCategories: { tc1: { transaction: "t1", category: "c1" } },
      },
      {},
    ]);

    await restoreBackup(service, olderBackup, { olderVersionConfirmed: true });
    await restoreBackup(service, olderBackup, { olderVersionConfirmed: true });

    expect(recordsOf(service, "t1")).toEqual([expect.objectContaining({ kind: SourceRecordKind.LEGACY, amount: -42.5 })]);
  });
});

describe("Manual records for Transactions typed by hand", () => {
  it("gives a Transaction typed by hand a Manual record", () => {
    const service = makeService();

    const transactionId = addManualTransaction(service, {
      accountId: "a1",
      date: new Date(DAY),
      description: "Market",
      amount: 12,
      transactionType: TransactionType.EXPENSE,
      tags: [],
    });

    expect(recordsOf(service, transactionId)).toEqual([
      expect.objectContaining({ kind: SourceRecordKind.MANUAL, amount: -12, description: "Market", date: "2026-01-15" }),
    ]);
    expect(recordLegacyTransactions(service)).toBe(0);
  });

  it("drops the Manual record with its Transaction instead of keeping it Dismissed", () => {
    const service = makeService();
    const transactionId = addManualTransaction(service, {
      accountId: "a1",
      date: new Date(DAY),
      description: "Market",
      amount: 12,
      transactionType: TransactionType.EXPENSE,
      tags: [],
    });

    service.deleteTransaction(transactionId);

    expect(service.store.getTable(Tables.sourceRecords)).toEqual({});
  });
});
