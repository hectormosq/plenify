/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import OverviewService from "./overview";
import { addManualTransaction } from "./sourceRecords";
import { changesOf } from "./changeHistory";
import {
  createMirror,
  followedTransactionOf,
  linkTransfer,
  mirrorLostBy,
  mirrorOf,
  otherSideCandidates,
  otherSideOf,
  transfersWithoutAnotherSide,
  unlinkTransfer,
  withMirrorDeleted,
} from "./linkedTransactions";
import { editTransactionByUser } from "./userEdits";
import { historyOf } from "./transactionHistory";
import { deleteTransactions } from "./transactionsNeedingAttention";
import { createAccount, mergeAccounts } from "./accounts";
import { applyAccountChoices, applySync, proposeAccounts } from "./bankIngest";
import { recordFileRow, startImport } from "./fileImports";
import { detachRecord, joinRecord, matchEarlierBankRecords, releaseJoinedRecord, undoMatch, undoMatchOfRecord } from "./matcher";
import { joinCandidate, markPossibleMatch, matchesToReview, reviewOf } from "./matchesToReview";
import type { BankConnection, BankSyncResponse } from "../bank/lib/wire";
import { SourceRecordKind } from "../models/sources";
import { Transaction, TransactionMark, TransactionType } from "../models/transaction";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const march = (day: number) => new Date(2026, 2, day);

function makeService() {
  const service = new PlenifyService();
  service.defaultCategoryId = "c_default";
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999999" },
    c_food: { name: "Food", color: "#00ff00" },
  });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "cash", { name: "Cash", kind: "Cash", currency: "EUR" });
  service.store.setRow(Tables.sources, "bank-main", { sourceKind: "bank", account: "main" });
  return service;
}

const add = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  addManualTransaction(service, {
    accountId: "main",
    date: march(10),
    description: "Invented withdrawal",
    amount: 50,
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
    ...over,
  });

const totalsOfMarch = (service: PlenifyService) => {
  const overview = new OverviewService(service.getTransactionsByRangeDate(march(1).toISOString(), march(31).toISOString()).ALL);
  return { income: overview.getTotalIncome(), expense: overview.getTotalExpense() };
};

const transactionIds = (service: PlenifyService) => service.store.getRowIds(Tables.transactions);

const actionsOf = (service: PlenifyService, id: string) => changesOf(service, id).map((change) => change.action);

const recordKindsOf = (service: PlenifyService, id: string) =>
  Object.values(service.store.getTable(Tables.sourceRecords))
    .filter((record) => record.transaction === id)
    .map((record) => record.kind);

describe("the other side of a Transfer to an Account kept by hand", () => {
  it("creates an incoming mirror there, linked, and counts neither side", () => {
    const service = makeService();
    const withdrawal = add(service, { mark: TransactionMark.TRANSFER });

    const mirror = createMirror(service, withdrawal, "cash")!;

    expect(service.getTransaction(mirror)).toMatchObject({
      accountId: "cash",
      amount: 50,
      currency: "EUR",
      date: march(10),
      description: "Invented withdrawal",
      transactionType: TransactionType.INCOME,
      mark: TransactionMark.TRANSFER,
      tags: ["c_default"],
    });
    expect(recordKindsOf(service, mirror)).toEqual([SourceRecordKind.MANUAL]);
    expect(otherSideOf(service, withdrawal)).toBe(mirror);
    expect(otherSideOf(service, mirror)).toBe(withdrawal);
    expect(totalsOfMarch(service)).toEqual({ income: 0, expense: 0 });
    expect(actionsOf(service, withdrawal)).toEqual(["mirror"]);
    expect(actionsOf(service, mirror)).toEqual([]);
  });

  it("marks the origin as a Transfer too", () => {
    const service = makeService();
    const withdrawal = add(service);

    createMirror(service, withdrawal, "cash");

    expect(service.getTransaction(withdrawal)?.mark).toBe(TransactionMark.TRANSFER);
    expect(changesOf(service, withdrawal)[0]).toMatchObject({ before: { mark: "" }, after: { mark: "TRANSFER" } });
  });

  it.each([
    ["an Account fed by the bank", { name: "Fed account", kind: "Savings", currency: "EUR" }, { sourceKind: "bank", account: "fed" }],
    ["an Account fed by files", { name: "Fed account", kind: "Savings", currency: "EUR" }, { sourceKind: "file", account: "fed" }],
    ["an Account in another currency", { name: "Fed account", kind: "Cash", currency: "USD" }, undefined],
    ["a Sample data Account", { name: "Fed account", kind: "Cash", currency: "EUR", sample: true }, undefined],
  ])("creates no mirror in %s", (_, account, source) => {
    const service = makeService();
    service.store.setRow(Tables.accounts, "fed", account);
    if (source) service.store.setRow(Tables.sources, "fed-source", source);
    const withdrawal = add(service);

    expect(createMirror(service, withdrawal, "fed")).toBeUndefined();
    expect(createMirror(service, withdrawal, "main")).toBeUndefined();
    expect(transactionIds(service)).toEqual([withdrawal]);
  });

  it("creates only one mirror for a Transaction", () => {
    const service = makeService();
    const withdrawal = add(service);
    createMirror(service, withdrawal, "cash");

    expect(createMirror(service, withdrawal, "cash")).toBeUndefined();
    expect(transactionIds(service)).toHaveLength(2);
  });
});

function withTwoImportedAccounts() {
  const service = makeService();
  service.store.setRow(Tables.accounts, "card", { name: "Card", kind: "Card", currency: "EUR" });
  service.store.setRow(Tables.sources, "bank-card", { sourceKind: "bank", account: "card" });
  const out = add(service, { description: "Card payment", amount: 300 });
  const into = add(service, {
    accountId: "card",
    date: march(14),
    description: "Payment received",
    amount: 300,
    transactionType: TransactionType.INCOME,
  });
  return { service, out, into };
}

describe("linking the two sides of a Transfer", () => {
  it.each([
    ["from the money going out", false],
    ["from the money coming in", true],
  ])("marks both and creates nothing, %s", (_, reversed) => {
    const { service, out, into } = withTwoImportedAccounts();

    expect(linkTransfer(service, ...((reversed ? [into, out] : [out, into]) as [string, string]))).toBe(true);

    expect(service.getTransaction(out)?.mark).toBe(TransactionMark.TRANSFER);
    expect(service.getTransaction(into)?.mark).toBe(TransactionMark.TRANSFER);
    expect(otherSideOf(service, out)).toBe(into);
    expect(otherSideOf(service, into)).toBe(out);
    expect(transactionIds(service)).toHaveLength(2);
    expect(actionsOf(service, out)).toEqual(["link"]);
    expect(actionsOf(service, into)).toEqual(["link"]);
    expect(changesOf(service, into)[0].actionId).toBe(changesOf(service, out)[0].actionId);
  });

  it.each<[string, Partial<Transaction>]>([
    ["of the same type", { transactionType: TransactionType.EXPENSE }],
    ["of another amount", { amount: 299.99 }],
    ["of another currency", { currency: "USD" as Transaction["currency"] }],
    ["of the same Account", { accountId: "main" }],
    ["without an Account", { accountId: undefined }],
    ["of Sample data", { sample: true }],
  ])("refuses a Transaction %s", (_, different) => {
    const { service, out } = withTwoImportedAccounts();
    const other = add(service, { accountId: "card", amount: 300, transactionType: TransactionType.INCOME, ...different });

    expect(otherSideCandidates(service, out).map((candidate) => candidate.id)).not.toContain(other);
    expect(linkTransfer(service, out, other)).toBe(false);
    expect(service.getTransaction(out)?.mark).toBeUndefined();
  });

  it("offers the Transactions that can be the other side, the closest date first, and none once linked", () => {
    const { service, out, into } = withTwoImportedAccounts();
    const sameDay = add(service, { accountId: "cash", amount: 300, transactionType: TransactionType.INCOME });

    expect(otherSideCandidates(service, out).map((candidate) => candidate.id)).toEqual([sameDay, into]);

    linkTransfer(service, out, into);

    expect(otherSideCandidates(service, out)).toEqual([]);
    expect(linkTransfer(service, out, sameDay)).toBe(false);
    expect(linkTransfer(service, sameDay, into)).toBe(false);
  });
});

function withMirror() {
  const service = makeService();
  const origin = add(service, { mark: TransactionMark.TRANSFER });
  const mirror = createMirror(service, origin, "cash")!;
  return { service, origin, mirror };
}

describe("a mirror", () => {
  it("follows the date, amount and type of its origin, in one action", () => {
    const { service, origin, mirror } = withMirror();

    editTransactionByUser(service, { id: origin, date: march(12), amount: 70, description: "Renamed" });

    expect(service.getTransaction(mirror)).toMatchObject({
      date: march(12),
      amount: 70,
      description: "Invented withdrawal",
      transactionType: TransactionType.INCOME,
    });
    const [change] = changesOf(service, mirror);
    expect(change).toMatchObject({ action: "edit", after: { amount: 70 } });
    expect(change.actionId).toBe(changesOf(service, origin).at(-1)!.actionId);
    expect(historyOf(service, mirror)[0].fields.map((field) => field.restorable)).toEqual([false, false]);

    editTransactionByUser(service, { id: origin, transactionType: TransactionType.INCOME });

    expect(service.getTransaction(mirror)?.transactionType).toBe(TransactionType.EXPENSE);
    expect(otherSideOf(service, origin)).toBe(mirror);
  });

  it("is told apart from its origin and can't be edited on its own", () => {
    const { service, origin, mirror } = withMirror();

    expect([followedTransactionOf(service, mirror), followedTransactionOf(service, origin)]).toEqual([origin, undefined]);
    expect([mirrorOf(service, origin), mirrorOf(service, mirror)]).toEqual([mirror, undefined]);
    for (const changes of [{ amount: 1 }, { notes: "Mine" }, { mark: "" as const }, { tags: ["c_food"] }]) {
      expect(() => editTransactionByUser(service, { id: mirror, ...changes })).toThrow("follows the other side");
    }
    expect(service.getTransaction(mirror)).toMatchObject({ amount: 50, mark: TransactionMark.TRANSFER, notes: "" });
  });

  it.each([
    ["marked Excluded", { mark: TransactionMark.EXCLUDED }],
    ["left without a mark", { mark: "" as const }],
    ["moved to the mirror's Account", { accountId: "cash" }],
  ])("stays on its own, editable, when its origin is %s", (_, changes) => {
    const { service, origin, mirror } = withMirror();
    expect(mirrorLostBy(service, { id: origin, ...changes })).toBe(mirror);
    expect(mirrorLostBy(service, { id: origin, mark: TransactionMark.TRANSFER, amount: 3 })).toBeUndefined();

    editTransactionByUser(service, { id: origin, ...changes });

    expect(otherSideOf(service, origin)).toBeUndefined();
    expect(service.getTransaction(mirror)).toMatchObject({ amount: 50, mark: TransactionMark.TRANSFER });
    expect(actionsOf(service, mirror)).toEqual(["unlink"]);
    expect(() => editTransactionByUser(service, { id: mirror, notes: "Mine" })).not.toThrow();
  });

  it("can be deleted along with the mark of its origin", () => {
    const { service, origin, mirror } = withMirror();

    withMirrorDeleted(service, origin, () => editTransactionByUser(service, { id: origin, mark: "" }));

    expect(transactionIds(service)).toEqual([origin]);
    expect(service.store.hasRow(Tables.sourceRecords, `manual:${mirror}`)).toBe(false);
    expect(service.store.getRowIds(Tables.links)).toEqual([]);
  });
});

describe("unlinking", () => {
  it("leaves both sides as Transfers without another side", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);

    unlinkTransfer(service, into);

    expect(otherSideOf(service, out)).toBeUndefined();
    expect(service.getTransaction(out)?.mark).toBe(TransactionMark.TRANSFER);
    expect(service.getTransaction(into)?.mark).toBe(TransactionMark.TRANSFER);
    expect(actionsOf(service, out)).toEqual(["link", "unlink"]);
    expect(actionsOf(service, into)).toEqual(["link", "unlink"]);
  });

  it("can delete the mirror along with it", () => {
    const { service, origin } = withMirror();

    withMirrorDeleted(service, origin, () => unlinkTransfer(service, origin));

    expect(transactionIds(service)).toEqual([origin]);
  });

  it("removes the mark of one imported side without touching the other", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);

    editTransactionByUser(service, { id: into, mark: "" });

    expect(otherSideOf(service, out)).toBeUndefined();
    expect(service.getTransaction(out)?.mark).toBe(TransactionMark.TRANSFER);
  });
});

describe("deleting one side of a Transfer", () => {
  it("leaves the other as it was, without a link, and says so in its History", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);
    const before = service.getTransaction(into);

    service.deleteTransaction(out);

    expect(service.getTransaction(into)).toEqual(before);
    expect(service.store.getRowIds(Tables.links)).toEqual([]);
    expect(historyOf(service, into)[0]).toMatchObject({ change: { action: "unlink" }, otherIds: [out] });
  });

  it("keeps the mirror unless asked to delete it too", () => {
    const { service, origin, mirror } = withMirror();

    service.deleteTransaction(origin);

    expect(transactionIds(service)).toEqual([mirror]);
    expect(service.store.getRowIds(Tables.links)).toEqual([]);
    expect(followedTransactionOf(service, mirror)).toBeUndefined();
  });

  it("can delete both sides, leaving nothing behind", () => {
    const { service, origin, mirror } = withMirror();

    deleteTransactions(service, [origin, mirror]);

    expect(transactionIds(service)).toEqual([]);
    for (const table of [Tables.links, Tables.changes, Tables.sourceRecords, Tables.transactionCategories]) {
      expect(service.store.getRowIds(table)).toEqual([]);
    }
  });

  it("keeps the origin when the mirror is deleted", () => {
    const { service, origin, mirror } = withMirror();

    service.deleteTransaction(mirror);

    expect(transactionIds(service)).toEqual([origin]);
    expect(service.getTransaction(origin)?.mark).toBe(TransactionMark.TRANSFER);
    expect(otherSideOf(service, origin)).toBeUndefined();
  });
});

describe("other writes and linked Transactions", () => {
  it("unlinks the sides that an Account merge puts in the same Account", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);

    expect(mergeAccounts(service, "card", "main")).toBe(true);

    expect(service.store.getRowIds(Tables.links)).toEqual([]);
    expect(service.getTransaction(out)?.mark).toBe(TransactionMark.TRANSFER);
    expect(actionsOf(service, out)).toEqual(["link", "unlink"]);
    expect(actionsOf(service, into)).toEqual(["link", "unlink"]);
  });

  it("keeps the link when an Account is merged into a third one", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);
    const other = createAccount(service, { name: "Other", kind: "Current", currency: "EUR" });

    mergeAccounts(service, "card", other);

    expect(otherSideOf(service, out)).toBe(into);
  });

  it("unlinks a side moved to the Account of the other", () => {
    const { service, out, into } = withTwoImportedAccounts();
    linkTransfer(service, out, into);

    service.moveTransactionToAccount(into, "main");

    expect(service.store.getRowIds(Tables.links)).toEqual([]);
  });

  it("round-trips links through a Backup", async () => {
    const { service, origin, mirror } = withMirror();
    const restored = makeService();

    await restored.importDb(service.exportDb());

    expect(otherSideOf(restored, origin)).toBe(mirror);
    expect(followedTransactionOf(restored, mirror)).toBe(origin);
  });

  it("ignores a link to a Transaction that isn't there, as a Backup merge could leave", () => {
    const { service, origin, mirror } = withMirror();

    service.store.delRow(Tables.transactions, mirror);

    expect(otherSideOf(service, origin)).toBeUndefined();
  });
});

const connection: BankConnection = {
  id: "conn-1",
  provider: "invented",
  institution: { name: "Demo Bank", country: "XX" },
  validUntil: "2027-05-20T00:00:00Z",
  createdAt: "2026-03-01T10:00:00Z",
  accounts: [
    {
      id: "acc-1",
      connectionId: "conn-1",
      matchKey: "hash-1",
      name: "Cash",
      currency: "EUR",
      institution: "Demo Bank",
      kind: "Current",
    },
  ],
};

const bankAnswer: BankSyncResponse = {
  syncedAt: "2026-03-13T10:00:00.000Z",
  accounts: [
    {
      connectionId: "conn-1",
      accountId: "acc-1",
      transactions: [
        {
          externalId: "e1",
          accountId: "acc-1",
          bookingDate: "2026-03-11",
          amount: 50,
          currency: "EUR",
          description: "INVENTED DEPOSIT",
          counterparty: "",
          status: "booked",
        },
      ],
      complete: true,
    },
  ],
  errors: [],
};

const syncIntoCash = (service: PlenifyService) => {
  applyAccountChoices(
    service,
    connection,
    proposeAccounts(service, connection).map(() => ({ bankAccountId: "acc-1", action: "addTo", accountId: "cash" }))
  );
  return applySync(service, bankAnswer);
};

function bankRecord(service: PlenifyService, recordId: string, transactionId: string, amount = 50, source = "bank-cash") {
  service.store.setRow(Tables.sources, source, { sourceKind: "bank", account: "cash" });
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source,
    bookingDate: "2026-03-11",
    amount,
    currency: "EUR",
    description: "INVENTED DEPOSIT",
    transaction: transactionId,
    dismissed: false,
  });
  return recordId;
}

describe("Matching a mirror", () => {
  it("offers it to a synced record, which it then takes over without a second Transaction", () => {
    const { service, origin, mirror } = withMirror();

    syncIntoCash(service);

    const [waiting] = matchesToReview(service);
    expect(reviewOf(service, waiting)?.candidates.map(({ id, typedByHand }) => [id, typedByHand])).toEqual([[mirror, true]]);

    expect(joinCandidate(service, waiting, mirror)).toBe(true);

    expect(transactionIds(service).sort()).toEqual([origin, mirror].sort());
    expect(service.getTransaction(mirror)).toMatchObject({ date: march(11), description: "INVENTED DEPOSIT" });
    expect(otherSideOf(service, origin)).toBe(mirror);
    expect(followedTransactionOf(service, mirror)).toBeUndefined();
    expect(mirrorOf(service, origin)).toBeUndefined();

    editTransactionByUser(service, { id: origin, date: march(5), amount: 70 });

    expect(service.getTransaction(mirror)).toMatchObject({ date: march(11), amount: 50 });
    expect(() => editTransactionByUser(service, { id: mirror, notes: "Mine now" })).not.toThrow();
  });

  it("is offered to an uploaded row too", () => {
    const { service, mirror } = withMirror();
    const row = { date: march(11), amount: 50, description: "Invented deposit row" };
    const importId = startImport(service, { accountId: "cash", fileName: "cash.csv", fileHash: "h", rows: [row], alreadySeenCount: 0 });

    const recordId = recordFileRow(service, importId, "row-1", row, mirror)!;
    joinRecord(service, recordId, mirror, { automatic: false, candidates: [mirror] });

    expect(transactionIds(service)).toHaveLength(2);
    expect(followedTransactionOf(service, mirror)).toBeUndefined();

    releaseJoinedRecord(service, recordId);

    expect(service.getTransaction(mirror)?.date).toEqual(march(10));
    expect(followedTransactionOf(service, mirror)).toBeDefined();
  });

  it("keeps following when the joined record is released after its origin changed", () => {
    const { service, origin, mirror } = withMirror();
    joinRecord(service, bankRecord(service, "r1", mirror), mirror, { automatic: false, candidates: [mirror] });
    editTransactionByUser(service, { id: origin, date: march(20) });

    releaseJoinedRecord(service, "r1");

    expect(service.getTransaction(mirror)?.date).toEqual(march(20));
  });

  it("takes along its mirror the date a joined record gives the origin", () => {
    const { service, origin, mirror } = withMirror();
    service.store.setRow(Tables.sourceRecords, "from-bank", {
      kind: SourceRecordKind.BANK,
      source: "bank-main",
      bookingDate: "2026-03-11",
      amount: -50,
      currency: "EUR",
      description: "CASH MACHINE",
      transaction: origin,
      dismissed: false,
    });

    joinRecord(service, "from-bank", origin, { automatic: false, candidates: [origin] });

    expect(service.getTransaction(mirror)?.date).toEqual(march(11));
  });
});

function withALinkedTransactionWaitingForReview() {
  const { service, out, into } = withTwoImportedAccounts();
  const typed = add(service, { description: "Payment typed by hand", amount: 300 });
  service.store.delRow(Tables.sourceRecords, `manual:${out}`);
  service.store.setRow(Tables.sourceRecords, "r-out", {
    kind: SourceRecordKind.BANK,
    source: "bank-main",
    bookingDate: "2026-03-10",
    amount: -300,
    currency: "EUR",
    description: "Card payment",
    transaction: out,
    dismissed: false,
  });
  linkTransfer(service, out, into);
  markPossibleMatch(service, out);
  return { service, out, into, typed };
}

describe("a linked Transaction joined into another", () => {
  it("leaves its link to the one that stays, marked as Transfer", () => {
    const { service, out, into, typed } = withALinkedTransactionWaitingForReview();

    expect(joinCandidate(service, out, typed)).toBe(true);

    expect(otherSideOf(service, into)).toBe(typed);
    expect(otherSideOf(service, typed)).toBe(into);
    expect(service.getTransaction(typed)?.mark).toBe(TransactionMark.TRANSFER);
    expect(historyOf(service, into)[0].otherIds).toEqual([typed]);
  });

  it("takes it back when the Match is undone", () => {
    const { service, out, into } = withTwoImportedAccounts();
    const bank = add(service, { amount: 300, description: "CARD PAYMENT" });
    service.store.delRow(Tables.sourceRecords, `manual:${bank}`);
    service.store.delRow(Tables.sourceRecords, `manual:${out}`);
    service.store.setRow(Tables.sourceRecords, `legacy:${out}`, { kind: SourceRecordKind.LEGACY, transaction: out });
    service.store.setRow(Tables.sources, "bank-new", { sourceKind: "bank", account: "main" });
    service.store.setRow(Tables.sourceRecords, "r-bank", {
      kind: SourceRecordKind.BANK,
      source: "bank-new",
      bookingDate: "2026-03-10",
      amount: -300,
      currency: "EUR",
      description: "CARD PAYMENT",
      transaction: bank,
      dismissed: false,
    });
    linkTransfer(service, out, into);

    expect(matchEarlierBankRecords(service)).toBe(1);
    expect(otherSideOf(service, into)).toBe(bank);
    expect(service.getTransaction(bank)?.mark).toBe(TransactionMark.TRANSFER);

    expect(undoMatch(service, bank)).toBe(out);

    expect(otherSideOf(service, into)).toBe(out);
    expect(otherSideOf(service, bank)).toBeUndefined();
    expect(service.getTransaction(bank)?.mark).toBeUndefined();
    expect(service.getTransaction(out)?.mark).toBe(TransactionMark.TRANSFER);
    expect(historyOf(service, into)[0].otherIds).toEqual([out]);
  });

  it("does not bring back a link the user removed after the join", () => {
    const { service, out, typed } = withALinkedTransactionWaitingForReview();
    joinCandidate(service, out, typed);
    unlinkTransfer(service, typed);
    bankRecord(service, "r2", typed, -300, "other");

    undoMatchOfRecord(service, "r-out");

    expect(service.store.getRowIds(Tables.links)).toEqual([]);
  });

  it("is dropped when the one that stays has its own, and comes back on undo", () => {
    const { service, out, into, typed } = withALinkedTransactionWaitingForReview();
    const second = add(service, { accountId: "cash", amount: 300, transactionType: TransactionType.INCOME });
    linkTransfer(service, typed, second);
    bankRecord(service, "r2", typed, -300, "other");

    joinCandidate(service, out, typed);

    expect(otherSideOf(service, typed)).toBe(second);
    expect(otherSideOf(service, into)).toBeUndefined();
    expect(service.getTransaction(into)?.mark).toBe(TransactionMark.TRANSFER);

    detachRecord(service, "r-out");

    expect(otherSideOf(service, into)).toBeDefined();
    expect(otherSideOf(service, typed)).toBe(second);
  });
});

describe("the History of an origin", () => {
  it("offers no restore that would leave its mirror behind", () => {
    const { service, origin } = withMirror();
    editTransactionByUser(service, { id: origin, mark: TransactionMark.EXCLUDED });
    editTransactionByUser(service, { id: origin, mark: TransactionMark.TRANSFER });
    createMirror(service, origin, "cash");

    const restorable = historyOf(service, origin).flatMap((entry) => entry.fields.filter((field) => field.restorable));

    expect(restorable.map((field) => field.from)).not.toContain(TransactionMark.EXCLUDED);
  });
});

describe("Transfers without another side", () => {
  const listed = (service: PlenifyService) => transfersWithoutAnotherSide(service).map(({ id }) => id);

  it("lists exactly the Transfers with no link, newest first, and drops one once linked", () => {
    const { service, out, into } = withTwoImportedAccounts();
    add(service, { amount: 7 });
    add(service, { amount: 8, mark: TransactionMark.EXCLUDED });
    expect(listed(service)).toEqual([]);

    editTransactionByUser(service, { id: out, mark: TransactionMark.TRANSFER });
    editTransactionByUser(service, { id: into, mark: TransactionMark.TRANSFER });
    expect(listed(service)).toEqual([into, out]);
    expect(totalsOfMarch(service)).toEqual({ income: 0, expense: 7 });

    linkTransfer(service, out, into);

    expect(listed(service)).toEqual([]);
  });
});

describe("joining a linked Transaction into one that can't be a Transfer", () => {
  it.each<[string, (service: PlenifyService, typed: string) => void, TransactionMark | undefined]>([
    ["Excluded", (service, typed) => editTransactionByUser(service, { id: typed, mark: TransactionMark.EXCLUDED }), TransactionMark.EXCLUDED],
    [
      "split",
      (service, typed) =>
        editTransactionByUser(service, {
          id: typed,
          split: [
            { id: "p1", amount: 100, categories: [], excluded: false },
            { id: "p2", amount: 200, categories: [], excluded: false },
          ],
        }),
      undefined,
    ],
    [
      "set to count by the user",
      (service, typed) => {
        editTransactionByUser(service, { id: typed, mark: TransactionMark.EXCLUDED });
        editTransactionByUser(service, { id: typed, mark: "" });
      },
      undefined,
    ],
  ])("keeps one %s as it is, and drops the link", (_, prepare, mark) => {
    const { service, out, into, typed } = withALinkedTransactionWaitingForReview();
    prepare(service, typed);

    expect(joinCandidate(service, out, typed)).toBe(true);

    expect(service.getTransaction(typed)?.mark).toBe(mark);
    expect(service.store.getRowIds(Tables.links)).toEqual([]);
    expect(service.getTransaction(into)?.mark).toBe(TransactionMark.TRANSFER);
  });
});

describe("a pair moved to another currency", () => {
  it("is unlinked, after asking about the mirror", () => {
    const { service, origin } = withMirror();
    service.store.setRow(Tables.accounts, "abroad", { name: "Abroad", kind: "Current", currency: "USD" });

    expect(mirrorLostBy(service, { id: origin, accountId: "abroad" })).toBeDefined();

    editTransactionByUser(service, { id: origin, accountId: "abroad" });

    expect(service.store.getRowIds(Tables.links)).toEqual([]);
  });
});
