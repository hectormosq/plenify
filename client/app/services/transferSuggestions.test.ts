/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction } from "./sourceRecords";
import { rejectTransferSuggestion, transferCandidates, transferSuggestions } from "./transferSuggestions";
import { createMirror, linkTransfer, otherSideCandidates } from "./linkedTransactions";
import { changesOf } from "./changeHistory";
import { applyAccountChoices, applySync, proposeAccounts } from "./bankIngest";
import { joinRecord, undoMatchOfRecord } from "./matcher";
import type { BankConnection, BankSyncResponse } from "../bank/lib/wire";
import { SourceRecordKind } from "../models/sources";
import { reimburse } from "./reimbursements";
import { editTransactionByUser } from "./userEdits";
import { Transaction, TransactionMark, TransactionType } from "../models/transaction";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({ getStore: () => store, save: async () => undefined }),
}));

const march = (day: number) => new Date(2026, 2, day, 12);

function makeService() {
  const service = new PlenifyService();
  service.defaultCategoryId = "c_default";
  service.store.setTable(Tables.categories, { c_default: { name: "Uncategorized", color: "#999999" } });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "card", { name: "Card", kind: "Card", currency: "EUR" });
  service.store.setRow(Tables.accounts, "cash", { name: "Cash", kind: "Cash", currency: "EUR" });
  service.store.setRow(Tables.sources, "bank-main", { sourceKind: "bank", account: "main" });
  service.store.setRow(Tables.sources, "bank-card", { sourceKind: "bank", account: "card" });
  return service;
}

const add = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  addManualTransaction(service, {
    accountId: "main",
    date: march(10),
    description: "Card payment",
    amount: 300,
    transactionType: TransactionType.EXPENSE,
    tags: [],
    ...over,
  });

const addIncoming = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  add(service, {
    accountId: "card",
    date: march(14),
    description: "Payment received",
    transactionType: TransactionType.INCOME,
    ...over,
  });

function withAPair(over: Partial<Transaction> = {}) {
  const service = makeService();
  const out = add(service);
  const into = addIncoming(service, over);
  return { service, out, into };
}

const candidateIds = (service: PlenifyService, id: string) =>
  transferCandidates(service, id).map((candidate) => candidate.id);

describe("the Transactions suggested as the two sides of a Transfer", () => {
  it("suggests money out of one Account and the same amount into another 4 days later", () => {
    const { service, out, into } = withAPair();

    expect(candidateIds(service, out)).toEqual([into]);
    expect(candidateIds(service, into)).toEqual([out]);
    expect(transferSuggestions(service)).toEqual([out]);
  });

  it("suggests neither 5 days apart nor across a date it can't read", () => {
    const { service, out, into } = withAPair({ date: march(15) });

    expect(candidateIds(service, out)).toEqual([]);
    expect(candidateIds(service, into)).toEqual([]);
    expect(transferSuggestions(service)).toEqual([]);

    service.store.delCell(Tables.transactions, into, "date");

    expect(transferSuggestions(service)).toEqual([]);
  });

  it("counts days on the calendar, whichever side came first", () => {
    const service = makeService();
    const out = add(service, { date: new Date(2026, 2, 10, 0, 30) });
    const into = addIncoming(service, { date: new Date(2026, 2, 6, 23, 30) });

    expect(candidateIds(service, out)).toEqual([into]);
  });

  it.each<[string, Partial<Transaction>]>([
    ["of the same Account", { accountId: "main" }],
    ["of the same type", { transactionType: TransactionType.EXPENSE }],
    ["of another amount", { amount: 299.99 }],
    ["of another currency", { currency: "USD" as Transaction["currency"] }],
    ["of Sample data", { sample: true }],
    ["without an Account", { accountId: undefined }],
    ["Excluded", { mark: TransactionMark.EXCLUDED }],
    [
      "split",
      {
        split: [
          { id: "p1", amount: 100, categories: [], excluded: false },
          { id: "p2", amount: 200, categories: [], excluded: false },
        ],
      },
    ],
  ])("never suggests a Transaction %s", (_, different) => {
    const { service, out, into } = withAPair(different);

    expect(candidateIds(service, out)).toEqual([]);
    expect(candidateIds(service, into)).toEqual([]);
  });

  it("never suggests two Transactions that are both Sample data", () => {
    const service = makeService();
    add(service, { sample: true });
    addIncoming(service, { sample: true });

    expect(transferSuggestions(service)).toEqual([]);
  });

  it("never suggests a Transaction already linked, to another side or to a mirror", () => {
    const { service, out, into } = withAPair();
    const sameAmount = addIncoming(service);
    linkTransfer(service, out, into);

    expect(candidateIds(service, sameAmount)).toEqual([]);

    const mirrored = add(service);
    createMirror(service, mirrored, "cash");

    expect(candidateIds(service, sameAmount)).toEqual([]);
  });

  it("never suggests a reimbursed Transaction", () => {
    const { service, out, into } = withAPair();
    const repayment = addIncoming(service, { accountId: "cash" });
    reimburse(service, { transaction: repayment, part: "" }, { transaction: out, part: "" });

    expect(candidateIds(service, into)).toEqual([]);
    expect(candidateIds(service, out)).toEqual([]);
  });

  it.each([
    ["the money going out", true, false],
    ["the money coming in", false, true],
    ["both", true, true],
  ])("suggests a pair with %s already marked Transfer", (_, markOut, markInto) => {
    const { service, out, into } = withAPair();
    if (markOut) editTransactionByUser(service, { id: out, mark: TransactionMark.TRANSFER });
    if (markInto) editTransactionByUser(service, { id: into, mark: TransactionMark.TRANSFER });

    expect(candidateIds(service, out)).toEqual([into]);
  });

  it("puts the closest description first, then the closest date", () => {
    const service = makeService();
    const out = add(service);
    const sameDay = addIncoming(service, { date: march(10), description: "Refund of something" });
    const worded = addIncoming(service, { date: march(14), description: "Card payment received" });
    const nextDay = addIncoming(service, { date: march(11), description: "Other thing" });

    expect(candidateIds(service, out)).toEqual([worded, sameDay, nextDay]);
  });

  it("marks and links nothing on its own", () => {
    const { service, out, into } = withAPair();
    const before = service.exportDb();

    transferSuggestions(service);
    transferCandidates(service, out);

    expect(service.exportDb()).toBe(before);
    expect(service.getTransaction(into)?.mark).toBeUndefined();
  });
});

const actionsOf = (service: PlenifyService, id: string) => changesOf(service, id).map((change) => change.action);

const rejectedPairs = (service: PlenifyService) => service.store.getRowCount(Tables.rejectedTransfers);

describe("saying a pair is not a Transfer", () => {
  it("never offers that pair again, from either side, and still offers the other candidates", () => {
    const { service, out, into } = withAPair();
    const other = addIncoming(service, { date: march(12) });

    rejectTransferSuggestion(service, into, out);

    expect(candidateIds(service, out)).toEqual([other]);
    expect(candidateIds(service, into)).toEqual([]);
    expect(candidateIds(service, other)).toEqual([out]);
    expect(service.getTransaction(out)?.mark).toBeUndefined();
    expect(actionsOf(service, out)).toEqual(["notATransfer"]);
    expect(actionsOf(service, into)).toEqual(["notATransfer"]);
    expect(changesOf(service, out)[0].actionId).toBe(changesOf(service, into)[0].actionId);
  });

  it("is ignored for two Transactions that are not suggested", () => {
    const { service, out, into } = withAPair({ date: march(20) });

    rejectTransferSuggestion(service, out, into);

    expect(rejectedPairs(service)).toBe(0);
    expect(actionsOf(service, out)).toEqual([]);
  });

  it("still lets the user link the two by hand", () => {
    const { service, out, into } = withAPair();
    rejectTransferSuggestion(service, out, into);

    expect(otherSideCandidates(service, out).map((candidate) => candidate.id)).toContain(into);
  });

  it("is remembered through a Backup round-trip, which a reload is too", async () => {
    const { service, out, into } = withAPair();
    rejectTransferSuggestion(service, out, into);

    const restored = makeService();
    await restored.importDb(service.exportDb());

    expect(restored.getTransaction(out)).toBeDefined();
    expect(candidateIds(restored, out)).toEqual([]);
  });

  it.each([
    ["the money going out", 0],
    ["the money coming in", 1],
  ])("is forgotten when %s is deleted", (_, side) => {
    const { service, out, into } = withAPair();
    rejectTransferSuggestion(service, out, into);

    service.deleteTransaction([out, into][side]!);

    expect(rejectedPairs(service)).toBe(0);
  });
});

function withASyncedPair() {
  const service = makeService();
  const connection: BankConnection = {
    id: "conn-1",
    provider: "invented",
    institution: { name: "Demo Bank", country: "XX" },
    validUntil: "2027-05-20T00:00:00Z",
    createdAt: "2026-03-01T10:00:00Z",
    accounts: ["main", "card"].map((account) => ({
      id: `acc-${account}`,
      connectionId: "conn-1",
      matchKey: `hash-${account}`,
      name: account,
      currency: "EUR",
      institution: "Demo Bank",
      kind: "Current",
    })),
  };
  const answer: BankSyncResponse = {
    syncedAt: "2026-03-15T10:00:00.000Z",
    accounts: ["main", "card"].map((account) => ({
      connectionId: "conn-1",
      accountId: `acc-${account}`,
      transactions: [
        {
          externalId: account,
          accountId: `acc-${account}`,
          bookingDate: "2026-03-11",
          amount: account === "main" ? -300 : 300,
          currency: "EUR",
          description: "INVENTED CARD PAYMENT",
          counterparty: "",
          status: "booked",
        },
      ],
      complete: true,
    })),
    errors: [],
  };
  expect(proposeAccounts(service, connection)).toHaveLength(2);
  const choices = connection.accounts.map((account) => ({
    bankAccountId: account.id,
    action: "addTo" as const,
    accountId: account.name,
  }));
  applyAccountChoices(service, connection, choices);
  const sync = () => applySync(service, answer);
  sync();
  return { service, sync };
}

describe("a Sync", () => {
  it("marks nothing and does not bring a rejected pair back", () => {
    const { service, sync } = withASyncedPair();
    const [out] = transferSuggestions(service);
    const [into] = transferCandidates(service, out!);
    expect(into?.mark).toBeUndefined();
    rejectTransferSuggestion(service, out!, into!.id!);

    sync();

    expect(service.store.getRowCount(Tables.transactions)).toBe(2);
    expect(transferSuggestions(service)).toEqual([]);
  });
});

function withARejectedPairAbsorbedInto(side: "out" | "into") {
  const { service, out, into } = withAPair();
  const waiting = side === "out" ? out : into;
  const { accountId, date, transactionType } = service.getTransaction(waiting)!;
  const chosen = add(service, { accountId, date, transactionType, description: "Typed earlier" });
  service.store.setCell(Tables.sourceRecords, `manual:${chosen}`, "kind", SourceRecordKind.LEGACY);
  const recordId = `manual:${waiting}`;
  service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: `bank-${accountId}` });
  rejectTransferSuggestion(service, out, into);
  joinRecord(service, recordId, chosen, { automatic: false, candidates: [chosen], absorbing: waiting });
  return { service, waiting, chosen, kept: side === "out" ? into : out, undo: () => undoMatchOfRecord(service, recordId) };
}

describe("a rejected pair whose Transaction is joined into another", () => {
  it.each(["out", "into"] as const)("holds for the Transaction that stays, joining the %s side", (side) => {
    const { service, chosen, kept } = withARejectedPairAbsorbedInto(side);

    expect(candidateIds(service, chosen)).toEqual([]);
    expect(candidateIds(service, kept)).toEqual([]);
  });

  it("goes back with the Transaction when the Match is undone", () => {
    const { service, waiting, chosen, kept, undo } = withARejectedPairAbsorbedInto("out");

    undo();

    expect(candidateIds(service, waiting)).toEqual([]);
    expect(candidateIds(service, chosen)).toEqual([kept]);
  });

  it("is forgotten when the Transaction that stays is deleted", () => {
    const { service, chosen } = withARejectedPairAbsorbedInto("out");

    service.deleteTransaction(chosen);

    expect(rejectedPairs(service)).toBe(0);
  });
});
