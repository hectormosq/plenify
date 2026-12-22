/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { applySync } from "./bankIngest";
import { coveragePeriodsOf } from "./coverage";
import {
  FileRow,
  fileSourceIdOf,
  listFileSources,
  moveImportToAccount,
  recordFileRow,
  rowIdentities,
  skipFileRow,
  startImport,
} from "./fileImports";
import { detachRecord, joinRecord, undoMatch } from "./matcher";
import { markDifferentMovements, revertDifferentMovements } from "./matchesToReview";
import { restoreRecord } from "./skippedRecords";
import { recordLegacyTransactions } from "./sourceRecords";
import type { BankEntry } from "../bank/lib/wire";
import { MatchMark, TransactionType } from "../models/transaction";
import { SourceKind, SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const BANK = "bank-source";
const FILES = fileSourceIdOf("a1");

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999" } });
  service.defaultCategoryId = "c_default";
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "a2", { name: "Savings", kind: "Savings", currency: "EUR" });
  service.store.setRow(Tables.sources, BANK, {
    sourceKind: SourceKind.BANK,
    account: "a1",
    bankAccountId: "acc-1",
    connectionId: "conn-1",
    status: "active",
  });
  return service;
}

const at = (iso: string) => new Date(`${iso}T10:00:00`).getTime();

const entry = (bookingDate: string, amount = -10, description = "Bank movement"): BankEntry => ({
  externalId: `${bookingDate}:${amount}`,
  accountId: "acc-1",
  bookingDate,
  amount,
  currency: "EUR",
  description,
  status: "booked",
});

const sync = (service: PlenifyService, day: string, transactions: BankEntry[], complete = true) =>
  applySync(
    service,
    {
      syncedAt: `${day}T10:00:00Z`,
      accounts: [{ connectionId: "conn-1", accountId: "acc-1", transactions, complete }],
      errors: [],
    },
    at(day)
  );

const row = (iso: string, amount = -5, description = "File movement"): FileRow => ({
  date: new Date(`${iso}T00:00:00`),
  amount,
  description,
});

const startUpload = (service: PlenifyService, rows: FileRow[], alreadySeenCount = 0, accountId = "a1") =>
  startImport(service, { accountId, fileName: "export.csv", fileHash: "h", rows, alreadySeenCount }, 1000);

function uploadWhole(service: PlenifyService, rows: FileRow[], accountId = "a1") {
  const importId = startUpload(service, rows, 0, accountId);
  rowIdentities(rows).forEach((identity, index) => skipFileRow(service, importId, identity, rows[index]));
  return importId;
}

function saveRow(service: PlenifyService, importId: string, rows: FileRow[], index: number, accountId = "a1") {
  const [transactionId] = Object.keys(
    service.addTransaction({
      accountId,
      date: rows[index].date,
      amount: Math.abs(rows[index].amount),
      description: rows[index].description,
      transactionType: TransactionType.EXPENSE,
      tags: [],
    })
  );
  recordFileRow(service, importId, rowIdentities(rows)[index], rows[index], transactionId);
  return transactionId;
}

const periods = (service: PlenifyService, sourceId: string) =>
  coveragePeriodsOf(service, sourceId).map(({ fromDate, toDate }) => `${fromDate}..${toDate}`);

const transactionDescribed = (service: PlenifyService, description: string) =>
  service.getTransactionsByRangeDate("2026-01-01T00:00:00", "2026-12-31T23:59:59").ALL.find(
    (transaction) => transaction.description === description
  );

const isFlagged = (service: PlenifyService, description: string) =>
  !!transactionDescribed(service, description)?.matchMarks?.includes(MatchMark.POSSIBLE_GAP_OR_DUPLICATE);

describe("Coverage periods of a Source", () => {
  it("shows what the files and the Sync of one Account each covered", () => {
    const service = makeService();
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);

    sync(service, "2026-04-20", [entry("2026-04-18"), entry("2026-04-02")]);

    expect(periods(service, FILES)).toEqual(["2026-01-05..2026-03-30"]);
    expect(periods(service, BANK)).toEqual(["2026-04-02..2026-04-20"]);
  });

  it("extends the period with a later Sync that reaches back into it", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-04-02"), entry("2026-04-18")]);

    sync(service, "2026-06-01", [entry("2026-04-18"), entry("2026-05-10")]);

    expect(periods(service, BANK)).toEqual(["2026-04-02..2026-06-01"]);
  });

  it("starts another period when the bank no longer delivers back to the last one", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-04-02"), entry("2026-04-18")]);

    sync(service, "2026-10-01", [entry("2026-07-03")]);

    expect(periods(service, BANK)).toEqual(["2026-04-02..2026-04-20", "2026-07-03..2026-10-01"]);
  });

  it("covers nothing with a Sync that is incomplete or brings no movement", () => {
    const service = makeService();

    sync(service, "2026-04-20", [entry("2026-04-02")], false);
    sync(service, "2026-04-21", []);

    expect(periods(service, BANK)).toEqual([]);
  });

  it("counts what a Source synced before Coverage periods were kept", () => {
    const service = makeService();
    service.store.setCell(Tables.sources, BANK, "cursor", "2026-04-18");
    for (const bookingDate of ["2026-02-01", "2026-04-18"]) {
      service.store.setRow(Tables.sourceRecords, bookingDate, {
        kind: SourceRecordKind.BANK,
        source: BANK,
        entryReference: `${bookingDate}:-10`,
        bookingDate,
        transaction: `t-${bookingDate}`,
      });
      service.store.setRow(Tables.transactions, `t-${bookingDate}`, { description: "Earlier" });
    }
    expect(periods(service, BANK)).toEqual(["2026-02-01..2026-04-18"]);

    sync(service, "2026-05-01", [entry("2026-04-18")]);

    expect(periods(service, BANK)).toEqual(["2026-02-01..2026-05-01"]);
  });

  it("joins the periods of overlapping files and keeps apart those that only share an edge day", () => {
    const service = makeService();
    uploadWhole(service, [row("2026-02-10"), row("2026-04-30")]);
    uploadWhole(service, [row("2026-01-01"), row("2026-03-31")]);
    uploadWhole(service, [row("2026-04-30", -6), row("2026-05-31")]);

    expect(periods(service, FILES)).toEqual(["2026-01-01..2026-04-30", "2026-04-30..2026-05-31"]);
  });

  it("cover a file only once each of its readable rows was saved, skipped or already seen", () => {
    const service = makeService();
    const rows = [row("2026-01-05"), row("2026-02-10"), row("2026-03-30"), row("2026-03-31", NaN)];
    const importId = startUpload(service, rows, 1);
    skipFileRow(service, importId, rowIdentities(rows)[0], rows[0]);
    expect(periods(service, FILES)).toEqual([]);
    expect(listFileSources(service)[0].imports[0].counts.notReviewed).toBe(1);

    skipFileRow(service, importId, rowIdentities(rows)[1], rows[1]);

    expect(periods(service, FILES)).toEqual(["2026-01-05..2026-03-31"]);
  });

  it("travel in the Backup", async () => {
    const service = makeService();
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);
    sync(service, "2026-04-20", [entry("2026-04-02")]);

    const restored = new PlenifyService();
    await restored.importDb(service.exportDb());

    expect(periods(restored, FILES)).toEqual(["2026-01-05..2026-03-30"]);
    expect(periods(restored, BANK)).toEqual(["2026-04-02..2026-04-20"]);
  });
});

describe("A movement missing from another Source that covers its date", () => {
  it("is flagged when it comes from Sync, except on the edge days of the period", () => {
    const service = makeService();
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);

    sync(service, "2026-04-20", [
      entry("2026-02-10", -1, "inside"),
      entry("2026-01-05", -2, "first day"),
      entry("2026-03-30", -3, "last day"),
      entry("2026-04-10", -4, "outside"),
    ]);

    expect(isFlagged(service, "inside")).toBe(true);
    expect(isFlagged(service, "first day")).toBe(false);
    expect(isFlagged(service, "last day")).toBe(false);
    expect(isFlagged(service, "outside")).toBe(false);
  });

  it("is not flagged by its own Source, another Account's or Sample data", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-01-02"), entry("2026-04-18")]);
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")], "a2");
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);
    service.store.setCell(Tables.sources, FILES, "sample", true);

    sync(service, "2026-04-21", [entry("2026-02-10", -1, "late")]);

    expect(isFlagged(service, "late")).toBe(false);
  });

  it("is not flagged when it matches, or may match, a Transaction", () => {
    const service = makeService();
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);
    ["t1", "t2", "t3"].forEach((id, index) =>
      service.store.setRow(Tables.transactions, id, {
        accountId: "a1",
        date: new Date("2026-02-10T00:00:00").getTime(),
        amount: index === 0 ? 1 : 2,
        currency: "EUR",
        transactionType: "EXPENSE",
        description: `existing ${id}`,
      })
    );
    recordLegacyTransactions(service);

    const result = sync(service, "2026-04-20", [
      entry("2026-02-10", -1, "joined"),
      entry("2026-02-10", -2, "doubtful"),
    ]);

    expect(result).toEqual({ created: 0, joined: 1, toReview: 1 });
    expect(isFlagged(service, "joined")).toBe(false);
    expect(isFlagged(service, "doubtful")).toBe(false);
  });

  it("loses the flag once a record of another Source joins it", () => {
    const service = makeService();
    const rows = [row("2026-01-05"), row("2026-02-10", -1, "from file"), row("2026-03-30")];
    const importId = uploadWhole(service, rows);
    sync(service, "2026-04-20", [entry("2026-02-10", -1, "from bank")]);
    expect(isFlagged(service, "from bank")).toBe(true);
    const transactionId = transactionDescribed(service, "from bank")!.id!;

    const recordId = recordFileRow(service, importId, rowIdentities(rows)[1], rows[1], transactionId)!;
    joinRecord(service, recordId, transactionId, { automatic: true, candidates: [transactionId] });

    expect(isFlagged(service, "from bank")).toBe(false);
  });

  it("is flagged when it is restored from Skipped without a match", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-01-02"), entry("2026-04-18")]);
    const rows = [row("2026-02-10", -1, "skipped")];
    const recordId = skipFileRow(service, startUpload(service, rows), rowIdentities(rows)[0], rows[0])!;

    restoreRecord(service, recordId);

    expect(isFlagged(service, "skipped")).toBe(true);
  });

  it("is flagged again by the Account its Import moves to", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-01-02"), entry("2026-04-18")]);
    const rows = [row("2026-02-10", -1, "moved")];
    const importId = startUpload(service, rows, 0, "a2");
    const transactionId = saveRow(service, importId, rows, 0, "a2");

    service.moveTransactionToAccount(transactionId, "a1");
    moveImportToAccount(service, importId, "a1", 0);
    expect(isFlagged(service, "moved")).toBe(true);

    service.moveTransactionToAccount(transactionId, "a2");
    moveImportToAccount(service, importId, "a2", 0);
    expect(isFlagged(service, "moved")).toBe(false);
  });

  it("is a Possible match instead when its Import moves to an Account that has a candidate", () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-01-02"), entry("2026-02-10", -1, "from bank"), entry("2026-04-18")]);
    const rows = [row("2026-02-10", -1, "moved")];
    const importId = startUpload(service, rows, 0, "a2");
    const transactionId = saveRow(service, importId, rows, 0, "a2");

    service.moveTransactionToAccount(transactionId, "a1");
    moveImportToAccount(service, importId, "a1", 0);

    expect(transactionDescribed(service, "moved")?.matchMarks).toEqual([MatchMark.POSSIBLE_MATCH]);
  });

  it("is flagged once the user says its candidates are different movements, until that is undone", () => {
    const service = makeService();
    uploadWhole(service, [row("2026-01-05"), row("2026-03-30")]);
    for (const id of ["t1", "t2"]) {
      service.store.setRow(Tables.transactions, id, {
        accountId: "a1",
        date: new Date("2026-02-10T00:00:00").getTime(),
        amount: 2,
        currency: "EUR",
        transactionType: "EXPENSE",
        description: id,
      });
    }
    recordLegacyTransactions(service);
    sync(service, "2026-04-20", [entry("2026-02-10", -2, "doubtful")]);
    const transactionId = transactionDescribed(service, "doubtful")!.id!;

    markDifferentMovements(service, transactionId);
    expect(transactionDescribed(service, "doubtful")?.matchMarks).toEqual([MatchMark.POSSIBLE_GAP_OR_DUPLICATE]);

    revertDifferentMovements(service, transactionId);
    expect(transactionDescribed(service, "doubtful")?.matchMarks).toEqual([MatchMark.POSSIBLE_MATCH]);
  });

  it("is flagged on both sides once an automatic match is undone", () => {
    const service = makeService();
    const rows = [row("2026-01-05"), row("2026-02-10", -1, "from file"), row("2026-03-30")];
    const importId = uploadWhole(service, rows);
    saveRow(service, importId, rows, 1);
    sync(service, "2026-04-20", [entry("2026-01-02", -9), entry("2026-02-10", -1, "from bank")]);
    const transactionId = transactionDescribed(service, "from bank")!.id!;
    expect(transactionDescribed(service, "from bank")?.matchMarks).toEqual([MatchMark.MATCHED_AUTOMATICALLY]);

    undoMatch(service, transactionId);

    expect(isFlagged(service, "from bank")).toBe(true);
    expect(isFlagged(service, "from file")).toBe(true);
  });

  it("is not flagged by what a Source delivered before the user reset the data", async () => {
    const service = makeService();
    sync(service, "2026-04-20", [entry("2026-01-02"), entry("2026-04-18")]);

    await service.reset();
    sync(service, "2026-04-21", [entry("2026-04-18")]);

    expect(periods(service, BANK)).toEqual([]);
  });
});

describe("File Sources with their Imports", () => {
  it("name the Account they feed and count each Import's rows by what became of them", () => {
    const service = makeService();
    const rows = [
      row("2026-01-05", -1, "new"),
      row("2026-01-06", -2, "joined"),
      row("2026-01-07", -3, "skipped"),
      row("2026-01-08", -4, "seen"),
    ];
    const identities = rowIdentities(rows);
    const importId = startUpload(service, rows, 1);
    service.store.setRow(Tables.transactions, "t-new", { accountId: "a1", description: "new" });
    service.store.setRow(Tables.transactions, "t-old", { accountId: "a1", description: "old", amount: 2 });
    recordLegacyTransactions(service);
    recordFileRow(service, importId, identities[0], rows[0], "t-new");
    const joinedId = recordFileRow(service, importId, identities[1], rows[1], "t-old")!;
    joinRecord(service, joinedId, "t-old", { automatic: true, candidates: ["t-old"] });
    skipFileRow(service, importId, identities[2], rows[2]);

    expect(listFileSources(service)).toEqual([
      {
        id: FILES,
        accountName: "Main account",
        imports: [
          expect.objectContaining({
            fileName: "export.csv",
            createdTs: 1000,
            fromDate: "2026-01-05",
            toDate: "2026-01-08",
            counts: { new: 1, joined: 1, alreadySeen: 1, skipped: 1, notReviewed: 0 },
          }),
        ],
      },
    ]);

    detachRecord(service, joinedId);

    expect(listFileSources(service)[0].imports[0].counts).toEqual({ new: 2, joined: 0, alreadySeen: 1, skipped: 1, notReviewed: 0 });
  });

  it("don't claim how many rows were already seen for an Import made before that was counted", () => {
    const service = makeService();
    const importId = startUpload(service, [row("2026-01-05"), row("2026-03-30")]);
    service.store.delCell(Tables.imports, importId, "alreadySeenCount");
    service.store.delCell(Tables.imports, importId, "rowCount");

    expect(listFileSources(service)[0].imports[0].counts).toEqual({
      new: 0,
      joined: 0,
      alreadySeen: undefined,
      skipped: 0,
      notReviewed: 0,
    });
    expect(periods(service, FILES)).toEqual(["2026-01-05..2026-03-30"]);
  });
});
