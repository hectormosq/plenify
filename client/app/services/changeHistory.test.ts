/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { changesOf, changesOfRecord, changesWithAbsorbed, removeOrphanedChanges, writeChange } from "./changeHistory";
import { detachRecord, undoMatch } from "./matcher";
import { joinCandidate, markPossibleMatch } from "./matchesToReview";
import { restoreRecord } from "./skippedRecords";
import { deleteTransactions } from "./transactionsNeedingAttention";
import { editTransactionByUser } from "./userEdits";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const SOURCES = ["bank", "files", "oldBank"];

function serviceWith(...transactionIds: string[]) {
  const service = new PlenifyService();
  service.defaultCategoryId = "c_default";
  service.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999" } });
  service.store.setTable(Tables.accounts, { main: { name: "Main account", currency: "EUR" } });
  service.store.setTable(
    Tables.sources,
    Object.fromEntries(SOURCES.map((id) => [id, { sourceKind: id === "files" ? "file" : "bank", account: "main" }]))
  );
  transactionIds.forEach((id, index) => {
    service.addTransaction({
      id,
      accountId: "main",
      date: new Date(2026, 2, 10),
      description: id,
      amount: 2.5,
      transactionType: "EXPENSE" as never,
      tags: [],
    });
    service.store.setRow(Tables.sourceRecords, `record-${id}`, {
      kind: SOURCES[index] === "files" ? "file" : "bank",
      source: SOURCES[index],
      date: "2026-03-10",
      amount: -2.5,
      currency: "EUR",
      description: id,
      transaction: id,
    });
  });
  return service;
}

function join(service: PlenifyService, joinedId: string, survivorId: string) {
  markPossibleMatch(service, joinedId);
  expect(joinCandidate(service, joinedId, survivorId)).toBe(true);
}

const notesHistoryOf = (service: PlenifyService, transactionId: string) =>
  changesWithAbsorbed(service, transactionId)
    .filter((change) => change.action === "edit")
    .map((change) => [change.after.notes, change.transaction]);

function undoLastJoin(service: PlenifyService, survivorId: string) {
  const match = changesOf(service, survivorId)
    .filter((change) => change.action === "match")
    .pop();
  return match && detachRecord(service, match.record);
}

const namedTransactions = (service: PlenifyService) => [
  ...new Set(Object.values(service.store.getTable(Tables.changes)).map((row) => String(row.transaction))),
];

describe("the Change history of a Transaction that absorbed others", () => {
  function twoJoinsInARow() {
    const service = serviceWith("a", "b", "c");
    for (const id of ["a", "b", "c"]) editTransactionByUser(service, { id, notes: `note of ${id}` });
    join(service, "a", "b");
    join(service, "b", "c");
    return service;
  }

  it("includes theirs through several joins in a row, each still under its own id", () => {
    const service = twoJoinsInARow();

    expect(notesHistoryOf(service, "c")).toEqual([
      ["note of a", "a"],
      ["note of b", "b"],
      ["note of c", "c"],
    ]);
    expect(changesOf(service, "c").map((change) => change.action)).toEqual(["edit", "match"]);
  });

  it("goes back to each one's own when the joins are undone", () => {
    const service = twoJoinsInARow();

    expect(undoLastJoin(service, "c")).toBe("b");
    expect(notesHistoryOf(service, "c")).toEqual([["note of c", "c"]]);
    expect(notesHistoryOf(service, "b")).toEqual([["note of a", "a"], ["note of b", "b"]]);

    expect(undoLastJoin(service, "b")).toBe("a");
    for (const id of ["a", "b", "c"]) {
      expect(notesHistoryOf(service, id)).toEqual([[`note of ${id}`, id]]);
      expect(changesOf(service, id).pop()?.action).toBe("detach");
    }
  });

  it("is shared by the one that absorbed it last", () => {
    const service = serviceWith("a", "b", "c");
    editTransactionByUser(service, { id: "a", notes: "note of a" });
    join(service, "a", "b");
    detachRecord(service, "record-a");
    join(service, "a", "c");

    expect(notesHistoryOf(service, "b")).toEqual([]);
    expect(notesHistoryOf(service, "c")).toEqual([["note of a", "a"]]);
  });

  it("is deleted whole with the survivor, and every record can be restored", () => {
    const service = twoJoinsInARow();

    service.deleteTransaction("c", 9000);

    expect(namedTransactions(service)).toEqual([""]);
    for (const id of ["a", "b", "c"]) {
      expect(changesOfRecord(service, `record-${id}`)).toEqual([
        expect.objectContaining({ action: "dismiss", transaction: "", ts: 9000 }),
      ]);
      expect(restoreRecord(service, `record-${id}`)).toBeDefined();
    }
  });
});

describe("deleting Transactions", () => {
  it("keeps the history of one that a Match absorbed before", () => {
    const service = serviceWith("a", "b");
    editTransactionByUser(service, { id: "a", notes: "note of a" });
    join(service, "a", "b");

    service.deleteTransaction("a");

    expect(notesHistoryOf(service, "b")).toEqual([["note of a", "a"]]);
  });

  it("deletes the Changes of each one, leaving the others' and one action for them all", () => {
    const service = serviceWith("a", "b", "c");
    for (const id of ["a", "b", "c"]) editTransactionByUser(service, { id, notes: "note" });

    deleteTransactions(service, ["a", "b"]);

    expect(namedTransactions(service).sort()).toEqual(["", "c"]);
    const [onA] = changesOfRecord(service, "record-a");
    const [onB] = changesOfRecord(service, "record-b");
    expect(onA.actionId).not.toBe("");
    expect(onB.actionId).toBe(onA.actionId);
  });
});

it("never leaves a Change naming a Transaction that is gone, whatever the order of actions", () => {
  const isLive = (service: PlenifyService, id: string) => service.store.hasRow(Tables.transactions, id);
  const orders = [
    ["join a b", "delete a", "undo b"],
    ["join a b", "undo b", "delete a", "join b c", "delete c"],
    ["join a b", "join b c", "delete b", "undo c", "delete b"],
    ["join a b", "undo b", "join b a", "delete a"],
    ["edit a", "join a c", "edit c", "undo c", "delete c", "edit a", "join a b", "delete b"],
  ];
  for (const order of orders) {
    const service = serviceWith("a", "b", "c");
    for (const step of order) {
      const [action, id, into] = step.split(" ");
      if (!isLive(service, id)) continue;
      if (action === "join") join(service, id, into);
      if (action === "delete") service.deleteTransaction(id);
      if (action === "edit") editTransactionByUser(service, { id, notes: `${step} ${Math.random()}` });
      if (action === "undo") undoLastJoin(service, id);
      const reachable = service.store
        .getRowIds(Tables.transactions)
        .flatMap((liveId) => changesWithAbsorbed(service, liveId).map((change) => change.transaction));
      for (const named of namedTransactions(service).filter(Boolean)) {
        expect({ order, step, named, found: reachable.includes(named) }).toEqual({ order, step, named, found: true });
      }
    }
  }
});

describe("the orphaned Changes stored before", () => {
  it("are removed once, keeping those of absorbed Transactions and those that name only a record", () => {
    const service = serviceWith("a", "b");
    editTransactionByUser(service, { id: "a", notes: "note" });
    join(service, "a", "b");
    writeChange(service, "gone", "dismiss", { automatic: false, record: "record-x" });
    writeChange(service, "", "dismiss", { automatic: false, record: "record-y" });

    expect(removeOrphanedChanges(service)).toBe(1);

    expect(namedTransactions(service).sort()).toEqual(["", "a", "b"]);
    writeChange(service, "gone", "dismiss", { automatic: false, record: "record-x" });
    expect(removeOrphanedChanges(service)).toBe(0);
  });
});

it("survives a Backup and its restore, with what it absorbed", async () => {
  const service = serviceWith("a", "b");
  editTransactionByUser(service, { id: "a", notes: "note of a" });
  join(service, "a", "b");
  const restored = new PlenifyService();

  await restored.importDb(service.exportDb());

  expect(changesWithAbsorbed(restored, "b")).toEqual(changesWithAbsorbed(service, "b"));
  expect(notesHistoryOf(restored, "b")).toEqual([["note of a", "a"]]);
  expect(undoMatch(restored, "b")).toBeUndefined();
});
