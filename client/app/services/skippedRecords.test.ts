/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { recordLegacyTransactions } from "./sourceRecords";
import { changesOfRecord } from "./changeHistory";
import { matchNewRecord } from "./matcher";
import { restoreRecord, skippedRecordsOf } from "./skippedRecords";
import { TransactionType } from "../models/transaction";
import { SourceKind, SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const BANK_SOURCE = "bank-source";
const FILE_SOURCE = "file-source:a1";
const NOW = 5000;

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999" } });
  service.defaultCategoryId = "c_default";
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.sources, BANK_SOURCE, { sourceKind: SourceKind.BANK, account: "a1", status: "active" });
  service.store.setRow(Tables.sources, FILE_SOURCE, { sourceKind: SourceKind.FILE, account: "a1" });
  return service;
}

const localDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

function legacyTransaction(service: PlenifyService, id: string, over: Record<string, string | number> = {}) {
  service.store.setRow(Tables.transactions, id, {
    accountId: "a1",
    date: localDay("2026-03-10"),
    description: "Coffee corner",
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    ...over,
  });
  recordLegacyTransactions(service);
}

function dismissedRecord(service: PlenifyService, recordId: string, over: Record<string, string | number | boolean> = {}) {
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: BANK_SOURCE,
    entryReference: recordId,
    bookingDate: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description: "CARD PAYMENT COFFEE CORNER",
    transaction: "",
    dismissed: true,
    ...over,
  });
  return recordId;
}

const recordOf = (service: PlenifyService, recordId: string) => service.store.getRow(Tables.sourceRecords, recordId);

describe("Deleting a Transaction", () => {
  it("leaves its bank, file and Legacy records Dismissed, each with a Change that names only the record", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    matchNewRecord(service, dismissedRecord(service, "bank-1", { dismissed: false }), NOW - 1);
    service.store.setRow(Tables.sourceRecords, "file-1", {
      kind: SourceRecordKind.FILE,
      source: FILE_SOURCE,
      rowIdentity: "row-1",
      date: "2026-03-10",
      amount: -2.5,
      description: "Coffee corner",
      transaction: "t1",
      dismissed: false,
    });

    service.deleteTransaction("t1", NOW);

    for (const recordId of ["legacy:t1", "bank-1", "file-1"]) {
      expect(recordOf(service, recordId)).toMatchObject({ transaction: "", dismissed: true });
      expect(changesOfRecord(service, recordId).pop()).toMatchObject({
        action: "dismiss",
        transaction: "",
        automatic: false,
        ts: NOW,
      });
    }
  });
});

describe("the Skipped list of a Source", () => {
  it("holds only that Source's Dismissed records, newest first", () => {
    const service = makeService();
    dismissedRecord(service, "older", { bookingDate: "2026-03-01" });
    dismissedRecord(service, "newer", { bookingDate: "2026-03-20", description: "BOOKSHOP" });
    dismissedRecord(service, "live", { dismissed: false, transaction: "t9" });
    dismissedRecord(service, "from-the-file", {
      kind: SourceRecordKind.FILE,
      source: FILE_SOURCE,
      bookingDate: "",
      date: "2026-03-05",
    });

    expect(skippedRecordsOf(service, BANK_SOURCE)).toEqual([
      { recordId: "newer", date: "2026-03-20", amount: -2.5, currency: "EUR", description: "BOOKSHOP" },
      { recordId: "older", date: "2026-03-01", amount: -2.5, currency: "EUR", description: "CARD PAYMENT COFFEE CORNER" },
    ]);
    expect(skippedRecordsOf(service, FILE_SOURCE).map((record) => record.recordId)).toEqual(["from-the-file"]);
  });
});

describe("Restoring a Skipped record", () => {
  it("joins the only Transaction it matches, and leaves the Skipped list", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    dismissedRecord(service, "bank-1");

    expect(restoreRecord(service, "bank-1", NOW)).toEqual({ outcome: "joined", transactionId: "t1", candidates: ["t1"] });

    expect(recordOf(service, "bank-1")).toMatchObject({ transaction: "t1", dismissed: false });
    expect(skippedRecordsOf(service, BANK_SOURCE)).toEqual([]);
    expect(service.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });

  it("waits in Matches to review as its own Transaction when several could be it", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    legacyTransaction(service, "t2");
    dismissedRecord(service, "bank-1");

    const restored = restoreRecord(service, "bank-1", NOW);

    expect(restored).toMatchObject({ outcome: "toReview", candidates: expect.arrayContaining(["t1", "t2"]) });
    expect(recordOf(service, "bank-1")).toMatchObject({ transaction: restored?.transactionId, dismissed: false });
    expect(service.store.getCell(Tables.transactions, restored!.transactionId, "possibleMatch")).toBe(true);
  });

  it("comes back as a new Transaction of the Source's Account when nothing matches", () => {
    const service = makeService();
    dismissedRecord(service, "file-1", {
      kind: SourceRecordKind.FILE,
      source: FILE_SOURCE,
      bookingDate: "",
      date: "2026-03-05",
      amount: 1200,
      description: "Salary",
    });

    const restored = restoreRecord(service, "file-1", NOW);

    expect(restored).toMatchObject({ outcome: "new", candidates: [] });
    expect(service.getTransaction(restored!.transactionId)).toMatchObject({
      accountId: "a1",
      date: new Date(localDay("2026-03-05")),
      amount: 1200,
      transactionType: TransactionType.INCOME,
      description: "Salary",
      tags: ["c_default"],
    });
    expect(service.store.getCell(Tables.transactions, restored!.transactionId, "possibleMatch")).toBeUndefined();
  });

  it("writes a restore Change on the Transaction it ends up in", () => {
    const service = makeService();
    dismissedRecord(service, "bank-1");

    const restored = restoreRecord(service, "bank-1", NOW);

    expect(changesOfRecord(service, "bank-1").pop()).toMatchObject({
      action: "restore",
      transaction: restored?.transactionId,
      chosen: restored?.transactionId,
      automatic: false,
      ts: NOW,
    });
  });

  it("does nothing to a record that isn't Dismissed", () => {
    const service = makeService();
    legacyTransaction(service, "t1");

    expect(restoreRecord(service, "legacy:t1", NOW)).toBeUndefined();
    expect(recordOf(service, "legacy:t1")).toMatchObject({ transaction: "t1", dismissed: false });
  });
});

describe("the Backup", () => {
  it("keeps Dismissed records and their Changes", async () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    legacyTransaction(service, "t2");
    service.store.setRow(Tables.transactionCategories, "t2-c", { transaction: "t2", category: "c_default" });
    service.deleteTransaction("t1", NOW);

    const restored = makeService();
    await restored.importDb(service.exportDb());

    expect(recordOf(restored, "legacy:t1")).toMatchObject({ transaction: "", dismissed: true });
    expect(changesOfRecord(restored, "legacy:t1").map((change) => change.action)).toEqual(["dismiss"]);
  });
});
