/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction, recordLegacyTransactions } from "./sourceRecords";
import { changesOf, detachRecord, joinRecord, matchEarlierBankRecords, matchNewRecord, undoMatch } from "./matcher";
import { editTransactionByUser } from "./userEdits";
import { recordFileRow, skipFileRow, startImport } from "./fileImports";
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

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999" },
    c_food: { name: "Food", color: "#0f0" },
  });
  service.defaultCategoryId = "c_default";
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "a2", { name: "Savings", kind: "Savings", currency: "EUR" });
  service.store.setRow(Tables.sources, BANK_SOURCE, { sourceKind: SourceKind.BANK, account: "a1", status: "active" });
  service.store.setRow(Tables.sources, FILE_SOURCE, { sourceKind: SourceKind.FILE, account: "a1" });
  return service;
}

const localDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
};

function storedTransaction(
  service: PlenifyService,
  id: string,
  over: Record<string, string | number | boolean> = {},
  categories: string[] = ["c_food"]
) {
  service.store.setRow(Tables.transactions, id, {
    accountId: "a1",
    date: localDay("2026-03-10"),
    description: "Coffee corner",
    notes: "",
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    ...over,
  });
  categories.forEach((category, index) =>
    service.store.setRow(Tables.transactionCategories, `${id}-c${index}`, { transaction: id, category })
  );
}

function legacyTransaction(service: PlenifyService, id: string, over: Record<string, string | number | boolean> = {}) {
  storedTransaction(service, id, over);
  recordLegacyTransactions(service);
}

let recordCount = 0;
function newBankRecord(service: PlenifyService, over: Record<string, string | number | boolean> = {}) {
  const recordId = `bank-record-${++recordCount}`;
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: BANK_SOURCE,
    entryReference: recordId,
    bookingDate: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description: "CARD PAYMENT COFFEE CORNER",
    counterparty: "Coffee corner",
    transaction: "",
    dismissed: false,
    ...over,
  });
  return recordId;
}

const transactionOf = (service: PlenifyService, recordId: string) =>
  String(service.store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");

describe("matching a new Source record", () => {
  it("joins the only Legacy candidate on its own and marks it Matched automatically", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    const recordId = newBankRecord(service);

    expect(matchNewRecord(service, recordId)).toEqual({ outcome: "joined", transactionId: "t1", candidates: ["t1"] });
    expect(transactionOf(service, recordId)).toBe("t1");
    expect(service.store.getCell(Tables.transactions, "t1", "matchedAutomatically")).toBe(true);
    expect(service.store.getRowIds(Tables.transactions)).toEqual(["t1"]);
  });
});

function manualTransaction(service: PlenifyService, isoDay = "2026-03-10") {
  return addManualTransaction(service, {
    accountId: "a1",
    date: new Date(localDay(isoDay)),
    description: "Coffee",
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
  });
}

function fileRecordOn(service: PlenifyService, transactionId: string) {
  service.store.setRow(Tables.sourceRecords, `file-of-${transactionId}`, {
    kind: SourceRecordKind.FILE,
    source: FILE_SOURCE,
    rowIdentity: `row-${transactionId}`,
    date: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description: "Coffee corner",
    transaction: transactionId,
    dismissed: false,
  });
}

describe("which Transactions are candidates", () => {
  it("joins a file record's Transaction on its own", () => {
    const service = makeService();
    storedTransaction(service, "t1");
    fileRecordOn(service, "t1");

    expect(matchNewRecord(service, newBankRecord(service))).toMatchObject({ outcome: "joined", transactionId: "t1" });
  });

  it("sends two candidates to review and creates nothing", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    legacyTransaction(service, "t2", { date: localDay("2026-03-11") });
    const recordId = newBankRecord(service);

    expect(matchNewRecord(service, recordId)).toEqual({ outcome: "toReview", candidates: ["t1", "t2"] });
    expect(transactionOf(service, recordId)).toBe("");
    expect(service.store.getRowIds(Tables.transactions)).toEqual(["t1", "t2"]);
    expect(service.store.getCell(Tables.transactions, "t1", "matchedAutomatically")).toBeUndefined();
  });

  it("sends a single Transaction typed by hand to review", () => {
    const service = makeService();
    const manualId = manualTransaction(service);

    expect(matchNewRecord(service, newBankRecord(service))).toEqual({ outcome: "toReview", candidates: [manualId] });
  });

  it("returns new when nothing matches", () => {
    const service = makeService();

    expect(matchNewRecord(service, newBankRecord(service))).toEqual({ outcome: "new", candidates: [] });
  });

  it.each([
    ["another Account", { accountId: "a2" }],
    ["another currency", { currency: "USD" }],
    ["the other sign", { transactionType: TransactionType.INCOME }],
    ["another amount", { amount: 2.51 }],
    ["Sample data", { sample: true }],
  ])("never matches a Transaction in %s", (_, over) => {
    const service = makeService();
    legacyTransaction(service, "t1", over);

    expect(matchNewRecord(service, newBankRecord(service)).outcome).toBe("new");
  });

  it("never matches real data from a Source of Sample data", () => {
    const service = makeService();
    service.store.setCell(Tables.sources, BANK_SOURCE, "sample", true);
    legacyTransaction(service, "t1");

    expect(matchNewRecord(service, newBankRecord(service)).outcome).toBe("new");
  });

  it("never matches a Transaction that already has a record from the same Source", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    newBankRecord(service, { transaction: "t1" });

    expect(matchNewRecord(service, newBankRecord(service)).outcome).toBe("new");
  });

  it.each([
    ["2026-03-09", "joined"],
    ["2026-03-11", "joined"],
    ["2026-03-08", "new"],
    ["2026-03-12", "new"],
  ])("holds the one-day window against a bank, file or Legacy candidate (booked %s)", (bookingDate, outcome) => {
    const service = makeService();
    legacyTransaction(service, "t1");

    expect(matchNewRecord(service, newBankRecord(service, { bookingDate })).outcome).toBe(outcome);
  });

  it.each([
    ["2026-03-07", "toReview"],
    ["2026-03-13", "toReview"],
    ["2026-03-06", "new"],
    ["2026-03-14", "new"],
  ])("holds the three-day window against a Transaction typed by hand (booked %s)", (bookingDate, outcome) => {
    const service = makeService();
    manualTransaction(service);

    expect(matchNewRecord(service, newBankRecord(service, { bookingDate })).outcome).toBe(outcome);
  });

  it("ranks candidates by how similar their description is", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { description: "Bakery" });
    legacyTransaction(service, "t2", { description: "Coffee corner" });

    expect(matchNewRecord(service, newBankRecord(service))).toEqual({ outcome: "toReview", candidates: ["t2", "t1"] });
  });
});

const categoriesOf = (service: PlenifyService, transactionId: string) =>
  Object.values(service.store.getTable(Tables.transactionCategories))
    .filter((row) => row.transaction === transactionId)
    .map((row) => row.category);

function newFileRecord(service: PlenifyService, over: Record<string, string | number | boolean> = {}) {
  const recordId = `file-record-${++recordCount}`;
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.FILE,
    source: FILE_SOURCE,
    rowIdentity: recordId,
    date: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description: "Coffee corner file row",
    transaction: "",
    dismissed: false,
    ...over,
  });
  return recordId;
}

describe("the values a joined Transaction shows", () => {
  it("takes the bank's booking date and description, and keeps its Categories, notes and kind", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11"), description: "coffee", notes: "with Ana" });

    matchNewRecord(service, newBankRecord(service, { bookingDate: "2026-03-10" }));

    expect(service.getTransaction("t1")).toMatchObject({
      date: new Date(localDay("2026-03-10")),
      description: "CARD PAYMENT COFFEE CORNER",
      notes: "with Ana",
      transactionType: TransactionType.EXPENSE,
      tags: ["c_food"],
    });
  });

  it("keeps the bank's date and description when a file row joins later", () => {
    const service = makeService();
    storedTransaction(service, "t1", { description: "CARD PAYMENT COFFEE CORNER" });
    newBankRecord(service, { transaction: "t1" });

    matchNewRecord(service, newFileRecord(service, { date: "2026-03-11" }));

    expect(service.getTransaction("t1")).toMatchObject({
      date: new Date(localDay("2026-03-10")),
      description: "CARD PAYMENT COFFEE CORNER",
    });
  });

  it("takes a file's date over one that was typed", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11") });

    matchNewRecord(service, newFileRecord(service, { date: "2026-03-10" }));

    expect(service.getTransaction("t1")).toMatchObject({ date: new Date(localDay("2026-03-10")), description: "Coffee corner" });
  });

  it("keeps the fields the user edited when a bank record joins later", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11") });
    editTransactionByUser(service, { id: "t1", description: "Coffee with the team", date: new Date(localDay("2026-03-11")) });
    editTransactionByUser(service, { id: "t1", date: new Date(localDay("2026-03-09")) });

    expect(matchNewRecord(service, newBankRecord(service)).outcome).toBe("joined");
    expect(service.getTransaction("t1")).toMatchObject({
      date: new Date(localDay("2026-03-09")),
      description: "Coffee with the team",
    });
  });

  it("locks only the fields whose value the user changed", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11") });
    editTransactionByUser(service, { id: "t1", description: "Coffee with the team", date: new Date(localDay("2026-03-11")) });

    matchNewRecord(service, newBankRecord(service));

    expect(service.getTransaction("t1")).toMatchObject({
      date: new Date(localDay("2026-03-10")),
      description: "Coffee with the team",
    });
  });
});


describe("the Change history of match decisions", () => {
  it("records an automatic match with its candidates and the one chosen", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11"), description: "coffee" });
    const recordId = newBankRecord(service);

    matchNewRecord(service, recordId);

    expect(changesOf(service, "t1")).toEqual([
      expect.objectContaining({
        action: "match",
        automatic: true,
        record: recordId,
        candidates: ["t1"],
        chosen: "t1",
        secondsToDecide: 0,
        before: expect.objectContaining({ date: localDay("2026-03-11"), description: "coffee", tags: ["c_food"] }),
        after: expect.objectContaining({ date: localDay("2026-03-10"), description: "CARD PAYMENT COFFEE CORNER" }),
      }),
    ]);
  });

  it("records a match the user chose, with the seconds it took", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    legacyTransaction(service, "t2");
    const recordId = newBankRecord(service);

    joinRecord(service, recordId, "t2", { automatic: false, candidates: ["t1", "t2"], secondsToDecide: 12 });

    expect(changesOf(service, "t2")).toEqual([
      expect.objectContaining({ action: "match", automatic: false, candidates: ["t1", "t2"], chosen: "t2", secondsToDecide: 12 }),
    ]);
    expect(service.store.getCell(Tables.transactions, "t2", "matchedAutomatically")).toBeUndefined();
  });

  it("is carried by the Backup", async () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    matchNewRecord(service, newBankRecord(service));

    const restored = makeService();
    await restored.importDb(service.exportDb());

    expect(changesOf(restored, "t1")).toEqual(changesOf(service, "t1"));
    expect(changesOf(restored, "t1")).toHaveLength(1);
  });
});

describe("undoing a match and detaching a record", () => {
  it("restores two Transactions when an automatic match is undone", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11"), description: "coffee" });
    const recordId = newBankRecord(service);
    matchNewRecord(service, recordId);

    const detachedId = undoMatch(service, "t1");

    expect(detachedId).toBeTruthy();
    expect(service.store.getRowIds(Tables.transactions).sort()).toEqual(["t1", detachedId].sort());
    expect(service.getTransaction("t1")).toMatchObject({ date: new Date(localDay("2026-03-11")), description: "coffee" });
    expect(service.store.getCell(Tables.transactions, "t1", "matchedAutomatically")).toBeUndefined();
    expect(service.getTransaction(detachedId!)).toMatchObject({
      accountId: "a1",
      date: new Date(localDay("2026-03-10")),
      description: "CARD PAYMENT COFFEE CORNER",
      amount: 2.5,
      transactionType: TransactionType.EXPENSE,
    });
    expect(transactionOf(service, recordId)).toBe(detachedId);
    expect(changesOf(service, "t1").map((change) => [change.action, change.automatic])).toEqual([
      ["match", true],
      ["undoMatch", false],
    ]);
    expect(changesOf(service, detachedId!).map((change) => change.action)).toEqual(["undoMatch"]);
  });

  it("has nothing to undo on a Transaction no match joined automatically", () => {
    const service = makeService();
    legacyTransaction(service, "t1");

    expect(undoMatch(service, "t1")).toBeUndefined();
    expect(changesOf(service, "t1")).toEqual([]);
  });

  it("detaches a file record into its own Transaction", () => {
    const service = makeService();
    storedTransaction(service, "t1", { description: "CARD PAYMENT COFFEE CORNER" });
    newBankRecord(service, { transaction: "t1" });
    const fileRecordId = newFileRecord(service);
    matchNewRecord(service, fileRecordId);

    const detachedId = detachRecord(service, fileRecordId);

    expect(transactionOf(service, fileRecordId)).toBe(detachedId);
    expect(service.getTransaction(detachedId!)).toMatchObject({ description: "Coffee corner file row", amount: 2.5 });
    expect(changesOf(service, "t1").map((change) => change.action)).toEqual(["match", "detach"]);
  });

  it("refuses to detach the only record of a Transaction", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    const legacyRecordId = "legacy:t1";

    expect(detachRecord(service, legacyRecordId)).toBeUndefined();
    expect(transactionOf(service, legacyRecordId)).toBe("t1");
    expect(changesOf(service, "t1")).toEqual([]);
  });

  it("makes a match with a Transaction typed by hand final, dropping its Manual record and keeping what the user typed", () => {
    const service = makeService();
    const manualId = manualTransaction(service);
    const recordId = newBankRecord(service);
    joinRecord(service, recordId, manualId, { automatic: false, candidates: [manualId] });

    expect(service.store.hasRow(Tables.sourceRecords, `manual:${manualId}`)).toBe(false);
    expect(service.getTransaction(manualId)).toMatchObject({ tags: ["c_food"], transactionType: TransactionType.EXPENSE });
    expect(detachRecord(service, recordId)).toBeUndefined();
    expect(transactionOf(service, recordId)).toBe(manualId);
  });

  it("keeps the Matched automatically mark while another automatic match still stands", () => {
    const service = makeService();
    legacyTransaction(service, "t1");
    const bankRecordId = newBankRecord(service);
    matchNewRecord(service, bankRecordId);
    const fileRecordId = newFileRecord(service);
    matchNewRecord(service, fileRecordId);

    detachRecord(service, fileRecordId);

    expect(service.store.getCell(Tables.transactions, "t1", "matchedAutomatically")).toBe(true);
    detachRecord(service, bankRecordId);
    expect(service.store.getCell(Tables.transactions, "t1", "matchedAutomatically")).toBeUndefined();
  });
});

function bankTransactionFromBeforeTheMatcher(service: PlenifyService, id: string, over: Record<string, string | number | boolean> = {}) {
  storedTransaction(service, id, { description: "CARD PAYMENT COFFEE CORNER", notes: "", ...over }, ["c_default"]);
  return newBankRecord(service, { transaction: id });
}

describe("matching the bank Transactions created before the matcher, once", () => {
  it("merges a clear-cut pair into the bank's Transaction, keeping the Legacy Categories, notes and kind", () => {
    const service = makeService();
    legacyTransaction(service, "legacy-t", { date: localDay("2026-03-11"), description: "coffee", notes: "with Ana" });
    const bankRecordId = bankTransactionFromBeforeTheMatcher(service, "bank-t");

    expect(matchEarlierBankRecords(service)).toBe(1);

    expect(service.store.getRowIds(Tables.transactions)).toEqual(["bank-t"]);
    expect(service.getTransaction("bank-t")).toMatchObject({
      date: new Date(localDay("2026-03-10")),
      description: "CARD PAYMENT COFFEE CORNER",
      notes: "with Ana",
      transactionType: TransactionType.EXPENSE,
      tags: ["c_food"],
    });
    expect(transactionOf(service, "legacy:legacy-t")).toBe("bank-t");
    expect(transactionOf(service, bankRecordId)).toBe("bank-t");
    expect(categoriesOf(service, "legacy-t")).toEqual([]);
    expect(service.store.getCell(Tables.transactions, "bank-t", "matchedAutomatically")).toBe(true);
    expect(changesOf(service, "bank-t")).toEqual([
      expect.objectContaining({ action: "match", automatic: true, record: "legacy:legacy-t", candidates: ["legacy-t"] }),
    ]);
  });

  it("fills only what the Legacy Transaction leaves empty from the bank's", () => {
    const service = makeService();
    storedTransaction(service, "legacy-t", { notes: "" }, ["c_default"]);
    recordLegacyTransactions(service);
    bankTransactionFromBeforeTheMatcher(service, "bank-t", { notes: "from the bank" });
    service.store.setRow(Tables.transactionCategories, "bank-t-c0", { transaction: "bank-t", category: "c_food" });

    matchEarlierBankRecords(service);

    expect(service.getTransaction("bank-t")).toMatchObject({ notes: "from the bank", tags: ["c_food"] });
  });

  it("leaves pairs that are not clear-cut for review", () => {
    const service = makeService();
    legacyTransaction(service, "legacy-1");
    legacyTransaction(service, "legacy-2");
    bankTransactionFromBeforeTheMatcher(service, "bank-t");

    expect(matchEarlierBankRecords(service)).toBe(0);
    expect(service.store.getRowIds(Tables.transactions).sort()).toEqual(["bank-t", "legacy-1", "legacy-2"]);
  });

  it("leaves a Legacy Transaction that two earlier bank Transactions could take for review", () => {
    const service = makeService();
    legacyTransaction(service, "legacy-t");
    bankTransactionFromBeforeTheMatcher(service, "bank-1");
    bankTransactionFromBeforeTheMatcher(service, "bank-2");

    expect(matchEarlierBankRecords(service)).toBe(0);
    expect(service.store.getRowIds(Tables.transactions).sort()).toEqual(["bank-1", "bank-2", "legacy-t"]);
  });

  it("runs only once", () => {
    const service = makeService();
    matchEarlierBankRecords(service);
    legacyTransaction(service, "legacy-t");
    bankTransactionFromBeforeTheMatcher(service, "bank-t");

    expect(matchEarlierBankRecords(service)).toBe(0);
    expect(service.store.getRowIds(Tables.transactions).sort()).toEqual(["bank-t", "legacy-t"]);
  });

  it("brings the Legacy Transaction back as it was when the merge is undone", () => {
    const service = makeService();
    legacyTransaction(service, "legacy-t", { date: localDay("2026-03-11"), description: "coffee", notes: "with Ana" });
    bankTransactionFromBeforeTheMatcher(service, "bank-t");
    matchEarlierBankRecords(service);

    expect(undoMatch(service, "bank-t")).toBe("legacy-t");

    expect(service.getTransaction("legacy-t")).toMatchObject({
      date: new Date(localDay("2026-03-11")),
      description: "coffee",
      notes: "with Ana",
      tags: ["c_food"],
    });
    expect(service.getTransaction("bank-t")).toMatchObject({ notes: "", tags: ["c_default"] });
    expect(transactionOf(service, "legacy:legacy-t")).toBe("legacy-t");
  });
});

describe("an uploaded row joined by the user", () => {
  const row = { date: new Date(localDay("2026-03-10")), amount: -2.5, description: "Coffee corner file row" };

  function uploadedRowJoining(service: PlenifyService, transactionId: string) {
    const importId = startImport(service, { accountId: "a1", fileName: "march.csv", fileHash: "hash", rows: [row] });
    const recordId = recordFileRow(service, importId, "row-1", row, transactionId)!;
    joinRecord(service, recordId, transactionId, { automatic: false, candidates: [transactionId], secondsToDecide: 4 });
    return importId;
  }

  it("gives the Transaction back its values when the row is skipped afterwards", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11") });
    const importId = uploadedRowJoining(service, "t1");
    expect(service.getTransaction("t1")?.date).toEqual(new Date(localDay("2026-03-10")));

    skipFileRow(service, importId, "row-1", row);

    expect(service.getTransaction("t1")?.date).toEqual(new Date(localDay("2026-03-11")));
    expect(changesOf(service, "t1").map((change) => change.action)).toEqual(["match", "undoMatch", "dismiss"]);
  });

  it("gives the Transaction back its values when the row is saved as new afterwards", () => {
    const service = makeService();
    legacyTransaction(service, "t1", { date: localDay("2026-03-11") });
    const importId = uploadedRowJoining(service, "t1");
    storedTransaction(service, "t-new", { date: localDay("2026-03-10") });

    recordFileRow(service, importId, "row-1", { date: new Date(localDay("2026-03-10")), amount: -2.5, description: "x" }, "t-new");

    expect(service.getTransaction("t1")?.date).toEqual(new Date(localDay("2026-03-11")));
  });
});
