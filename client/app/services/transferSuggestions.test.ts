/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction } from "./sourceRecords";
import { transferCandidates, transferSuggestions } from "./transferSuggestions";
import { createMirror, linkTransfer } from "./linkedTransactions";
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
