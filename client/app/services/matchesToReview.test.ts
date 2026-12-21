/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction, recordLegacyTransactions } from "./sourceRecords";
import { candidatesFor, candidatesForFileRow, changesOf, detachRecord, incomingRecordOf, matchNewRecord } from "./matcher";
import { recordFileRow, startImport } from "./fileImports";
import {
  differentMovementsDecisionOf,
  keptAsDifferentMovements,
  joinCandidate,
  markDifferentMovements,
  markPossibleMatch,
  matchesToReview,
  revertDifferentMovements,
  reviewOf,
} from "./matchesToReview";
import { TransactionType } from "../models/transaction";
import { SourceKind, SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const BANK_SOURCE = "bank-source";

function makeService() {
  const service = new PlenifyService();
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999" },
    c_food: { name: "Food", color: "#0f0" },
    c_fun: { name: "Fun", color: "#00f" },
  });
  service.defaultCategoryId = "c_default";
  service.store.setRow(Tables.accounts, "a1", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.sources, BANK_SOURCE, { sourceKind: SourceKind.BANK, account: "a1", status: "active" });
  return service;
}

const localDay = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

function legacyTransaction(
  service: PlenifyService,
  id: string,
  { description = "Coffee corner", day = "2026-03-10", notes = "", tags = ["c_food"] } = {}
) {
  service.addTransaction({
    id,
    accountId: "a1",
    date: localDay(day),
    description,
    notes,
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    tags,
  });
  recordLegacyTransactions(service);
}

function manualTransaction(service: PlenifyService) {
  return addManualTransaction(service, {
    accountId: "a1",
    date: localDay("2026-03-11"),
    description: "Coffee with Ana",
    notes: "typed by hand",
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    tags: ["c_fun"],
  });
}

let entryCount = 0;
function syncedEntry(service: PlenifyService, description = "CARD PAYMENT COFFEE CORNER", tags = ["c_food"]) {
  const recordId = `bank-record-${++entryCount}`;
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: BANK_SOURCE,
    entryReference: recordId,
    bookingDate: "2026-03-10",
    amount: -2.5,
    currency: "EUR",
    description,
    transaction: "",
    dismissed: false,
  });
  const { outcome } = matchNewRecord(service, recordId);
  if (outcome === "joined") return { recordId, transactionId: "" };
  const transactionId = `synced-${entryCount}`;
  service.addTransaction({
    id: transactionId,
    accountId: "a1",
    date: localDay("2026-03-10"),
    description,
    amount: 2.5,
    currency: "EUR",
    transactionType: TransactionType.EXPENSE,
    tags,
  });
  service.store.setCell(Tables.sourceRecords, recordId, "transaction", transactionId);
  if (outcome === "toReview") markPossibleMatch(service, transactionId);
  return { recordId, transactionId };
}

const candidateIds = (service: PlenifyService, transactionId: string) =>
  reviewOf(service, transactionId)?.candidates.map((candidate) => candidate.id);

describe("a Possible match", () => {
  it("shows its candidates ranked by how similar their description is", () => {
    const service = makeService();
    legacyTransaction(service, "unrelated", { description: "Bakery" });
    legacyTransaction(service, "coffee", { description: "Coffee corner" });
    const { transactionId } = syncedEntry(service);

    expect(matchesToReview(service)).toEqual([transactionId]);
    expect(reviewOf(service, transactionId)).toEqual(
      expect.objectContaining({
        transaction: expect.objectContaining({ id: transactionId, description: "CARD PAYMENT COFFEE CORNER" }),
        sourceKind: SourceRecordKind.BANK,
      })
    );
    expect(candidateIds(service, transactionId)).toEqual(["coffee", "unrelated"]);
  });

  it("says which candidate was typed by hand", () => {
    const service = makeService();
    const manualId = manualTransaction(service);
    const { transactionId } = syncedEntry(service);

    expect(reviewOf(service, transactionId)?.candidates).toEqual([
      expect.objectContaining({ id: manualId, typedByHand: true, notes: "typed by hand" }),
    ]);
  });
});

const categoriesOf = (service: PlenifyService, transactionId: string) => service.getTransaction(transactionId)?.tags;

const recordsOf = (service: PlenifyService, transactionId: string) =>
  Object.entries(service.store.getTable(Tables.sourceRecords))
    .filter(([, record]) => record.transaction === transactionId)
    .map(([recordId]) => recordId);

describe("joining a candidate", () => {
  it("moves the record onto the chosen Transaction, keeps the user's fields and removes the Possible match", () => {
    const service = makeService();
    legacyTransaction(service, "coffee", { notes: "with the team", tags: ["c_fun"] });
    legacyTransaction(service, "other", { day: "2026-03-11" });
    const { recordId, transactionId } = syncedEntry(service);

    joinCandidate(service, transactionId, "other", { secondsToDecide: 7, now: 1000 });

    expect(service.getTransaction(transactionId)).toBeUndefined();
    expect(matchesToReview(service)).toEqual([]);
    expect(recordsOf(service, "other")).toEqual(["legacy:other", recordId]);
    expect(service.getTransaction("other")).toEqual(
      expect.objectContaining({ description: "CARD PAYMENT COFFEE CORNER", tags: ["c_food"] })
    );
    expect(service.getTransaction("other")?.matchMarks).toBeUndefined();
    expect(changesOf(service, "other")).toEqual([
      expect.objectContaining({
        action: "match",
        automatic: false,
        record: recordId,
        candidates: ["coffee", "other"],
        chosen: "other",
        secondsToDecide: 7,
        ts: 1000,
      }),
    ]);
  });

  it("fills the chosen Transaction's empty notes and Categories from the one waiting for review", () => {
    const service = makeService();
    legacyTransaction(service, "coffee", { tags: [] });
    legacyTransaction(service, "other", { day: "2026-03-11" });
    const { transactionId } = syncedEntry(service, "CARD PAYMENT COFFEE CORNER", ["c_fun"]);
    service.store.setCell(Tables.transactions, transactionId, "notes", "from the bank");

    joinCandidate(service, transactionId, "coffee");

    expect(service.getTransaction("coffee")).toEqual(expect.objectContaining({ notes: "from the bank", tags: ["c_fun"] }));
  });

  it("brings the Transaction that waited for review back when its record is detached", () => {
    const service = makeService();
    legacyTransaction(service, "coffee");
    legacyTransaction(service, "other", { day: "2026-03-11" });
    const { recordId, transactionId } = syncedEntry(service);
    joinCandidate(service, transactionId, "coffee");

    expect(detachRecord(service, recordId)).toBe(transactionId);

    expect(service.getTransaction(transactionId)).toEqual(expect.objectContaining({ description: "CARD PAYMENT COFFEE CORNER" }));
    expect(service.getTransaction(transactionId)?.matchMarks).toBeUndefined();
    expect(service.getTransaction("coffee")?.description).toBe("Coffee corner");
  });

  it("makes a match with a Transaction typed by hand final, keeping its Categories, notes and kind", () => {
    const service = makeService();
    const manualId = manualTransaction(service);
    const { recordId, transactionId } = syncedEntry(service);

    joinCandidate(service, transactionId, manualId);

    expect(recordsOf(service, manualId)).toEqual([recordId]);
    expect(service.getTransaction(manualId)).toEqual(
      expect.objectContaining({ notes: "typed by hand", tags: ["c_fun"], transactionType: TransactionType.EXPENSE })
    );
    expect(categoriesOf(service, manualId)).toEqual(["c_fun"]);
    expect(detachRecord(service, recordId)).toBeUndefined();
  });

  it("refuses a Transaction that is not among the candidates", () => {
    const service = makeService();
    legacyTransaction(service, "coffee");
    legacyTransaction(service, "other", { day: "2026-03-11" });
    legacyTransaction(service, "elsewhere", { day: "2026-03-20" });
    const { transactionId } = syncedEntry(service);

    expect(joinCandidate(service, transactionId, "elsewhere")).toBe(false);
    expect(matchesToReview(service)).toEqual([transactionId]);
  });
});

describe("different movements", () => {
  function waitingWithTwoCandidates() {
    const service = makeService();
    legacyTransaction(service, "coffee");
    legacyTransaction(service, "other", { day: "2026-03-11" });
    return { service, ...syncedEntry(service) };
  }

  it("keeps the Transaction on its own, removes the Possible match and writes a Change", () => {
    const { service, recordId, transactionId } = waitingWithTwoCandidates();

    markDifferentMovements(service, transactionId, { secondsToDecide: 4, now: 2000 });

    expect(matchesToReview(service)).toEqual([]);
    expect(service.getTransaction(transactionId)?.matchMarks).toBeUndefined();
    expect(changesOf(service, transactionId)).toEqual([
      expect.objectContaining({
        action: "differentMovements",
        automatic: false,
        record: recordId,
        candidates: ["coffee", "other"],
        secondsToDecide: 4,
        ts: 2000,
      }),
    ]);
    expect(differentMovementsDecisionOf(service, transactionId)).toEqual(expect.objectContaining({ ts: 2000 }));
    expect(keptAsDifferentMovements(service)).toEqual([transactionId]);
  });

  it("never offers that pair again, while a new candidate still is", () => {
    const { service, recordId, transactionId } = waitingWithTwoCandidates();
    markDifferentMovements(service, transactionId);
    legacyTransaction(service, "later", { day: "2026-03-09" });

    const offered = candidatesFor(service, incomingRecordOf(service, recordId)).map((candidate) => candidate.transactionId);
    expect(offered).toEqual(["later"]);
  });

  it("offers the pair again once the decision is reverted", () => {
    const { service, transactionId } = waitingWithTwoCandidates();
    markDifferentMovements(service, transactionId, { now: 2000 });

    revertDifferentMovements(service, transactionId, 3000);

    expect(matchesToReview(service)).toEqual([transactionId]);
    expect(candidateIds(service, transactionId)).toEqual(["coffee", "other"]);
    expect(differentMovementsDecisionOf(service, transactionId)).toBeUndefined();
    expect(keptAsDifferentMovements(service)).toEqual([]);
    expect(changesOf(service, transactionId).map((change) => change.action)).toEqual([
      "differentMovements",
      "undoDifferentMovements",
    ]);
  });

  it("never offers that pair again when the same file row is uploaded again", () => {
    const service = makeService();
    legacyTransaction(service, "coffee");
    legacyTransaction(service, "other", { day: "2026-03-11" });
    const row = { date: localDay("2026-03-10"), amount: -2.5, description: "Coffee corner" };
    const waitingId = Object.keys(
      service.addTransaction({ ...row, accountId: "a1", amount: 2.5, transactionType: TransactionType.EXPENSE, tags: [] })
    )[0];
    const importId = startImport(service, { accountId: "a1", fileName: "march.csv", fileHash: "h", rows: [row] });
    recordFileRow(service, importId, "row-identity", row, waitingId);
    markPossibleMatch(service, waitingId);

    markDifferentMovements(service, waitingId);

    expect(candidatesForFileRow(service, "a1", row, "row-identity").map((candidate) => candidate.id)).toEqual([]);
  });

  it("carries the pairs in the Backup", async () => {
    const { service, transactionId } = waitingWithTwoCandidates();
    markDifferentMovements(service, transactionId);
    const restored = makeService();

    await restored.importDb(service.exportDb());

    expect(candidateIds(restored, transactionId)).toEqual([]);
  });
});
