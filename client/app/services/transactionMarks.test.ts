/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import OverviewService from "./overview";
import ChartService from "./chart";
import { createAccount, mergeAccounts } from "./accounts";
import { AccountChoice, applyAccountChoices, applySync, proposeAccounts } from "./bankIngest";
import { changesOf } from "./changeHistory";
import { DATA_VERSION } from "./dataVersion";
import { recordFileRow, startImport } from "./fileImports";
import { joinRecord, matchEarlierBankRecords, matchNewRecord, undoMatch } from "./matcher";
import { joinCandidate, markPossibleMatch } from "./matchesToReview";
import { addManualTransaction, recordLegacyTransactions } from "./sourceRecords";
import { historyOf, restoreValue } from "./transactionHistory";
import { editTransactionByUser } from "./userEdits";
import { Transaction, TransactionMark, TransactionType } from "../models/transaction";
import { SourceKind, SourceRecordKind } from "../models/sources";
import type { BankConnection, BankEntry, BankSyncResponse } from "../bank/lib/wire";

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
    c_pay: { name: "Pay", color: "#ffff00" },
  });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  return service;
}

const add = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  addManualTransaction(service, {
    accountId: "main",
    date: march(10),
    description: "Coffee corner",
    amount: 50,
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
    ...over,
  });

const ofMarch = (service: PlenifyService) =>
  service.getTransactionsByRangeDate(march(1).toISOString(), march(31).toISOString());

function totalsOfMarch(service: PlenifyService) {
  const overview = new OverviewService(ofMarch(service).ALL);
  const chart = new ChartService(ofMarch(service).EXPENSE, service.getCategories());
  chart.createSeries();
  return {
    income: overview.getTotalIncome(),
    expense: overview.getTotalExpense(),
    monthExpense: overview.getTransactionsByMonth()["202603"]?.totalExpense ?? 0,
    food: overview.getTransactionsByCategoryAndMonth().c_food?.month["202603"]?.amount ?? 0,
    charted: chart.getTotal(),
    slices: chart.getSeries(0).map(({ label, amount }) => [label, amount]),
  };
}

const markOf = (service: PlenifyService, transactionId: string) => service.getTransaction(transactionId)?.mark;

const setMark = (service: PlenifyService, id: string, mark: TransactionMark | "") =>
  editTransactionByUser(service, { id, mark });

describe("a marked Transaction and the totals", () => {
  const counted = {
    income: 1000,
    expense: 80,
    monthExpense: 80,
    food: -80,
    charted: 80,
    slices: [["Food", 80]],
  };

  function marchWithTwoExpenses() {
    const service = makeService();
    const dinner = add(service);
    add(service, { amount: 30 });
    add(service, { amount: 1000, transactionType: TransactionType.INCOME, tags: ["c_pay"] });
    return { service, dinner };
  }

  it.each([TransactionMark.EXCLUDED, TransactionMark.TRANSFER])(
    "leaves an expense marked %s out of every total until the mark is removed",
    (mark) => {
      const { service, dinner } = marchWithTwoExpenses();
      expect(totalsOfMarch(service)).toEqual(counted);

      setMark(service, dinner, mark);
      expect(totalsOfMarch(service)).toEqual({
        income: 1000,
        expense: 30,
        monthExpense: 30,
        food: -30,
        charted: 30,
        slices: [["Food", 30]],
      });
      expect(service.getTransaction(dinner)).toMatchObject({ mark, tags: ["c_food"], amount: 50 });
      expect(ofMarch(service).ALL.map((transaction) => transaction.id)).toContain(dinner);

      setMark(service, dinner, "");
      expect(totalsOfMarch(service)).toEqual(counted);
      expect(service.store.getCell(Tables.transactions, dinner, "mark")).toBeUndefined();
    }
  );

  it("shows zero for a month whose Transactions are all marked", () => {
    const service = makeService();
    add(service, { mark: TransactionMark.EXCLUDED });
    add(service, { mark: TransactionMark.TRANSFER, transactionType: TransactionType.INCOME });

    expect(totalsOfMarch(service)).toEqual({
      income: 0,
      expense: 0,
      monthExpense: 0,
      food: 0,
      charted: 0,
      slices: [],
    });
  });
});

describe("setting or removing a mark", () => {
  it("writes a Change for each, shown in the History", () => {
    const service = makeService();
    const id = add(service);

    setMark(service, id, TransactionMark.EXCLUDED);
    setMark(service, id, TransactionMark.TRANSFER);
    setMark(service, id, "");

    expect(historyOf(service, id).map(({ fields }) => fields.map(({ field, from, to }) => [field, from, to]))).toEqual([
      [["mark", "TRANSFER", ""]],
      [["mark", "EXCLUDED", "TRANSFER"]],
      [["mark", "", "EXCLUDED"]],
    ]);
  });

  it("writes no Change when the mark stays as it was", () => {
    const service = makeService();
    const id = add(service);

    setMark(service, id, "");

    expect(changesOf(service, id)).toEqual([]);
  });

  it.each([
    ["no mark", ""],
    ["the mark it had", TransactionMark.TRANSFER],
  ] as const)("can be restored from the History to %s", (_, earlier) => {
    const service = makeService();
    const id = add(service, earlier ? { mark: earlier } : {});
    setMark(service, id, TransactionMark.EXCLUDED);

    const [field] = historyOf(service, id)[0].fields;
    expect(field.restorable).toBe(true);
    restoreValue(service, id, field);

    expect(markOf(service, id)).toBe(earlier || undefined);
  });
});

const BANK_SOURCE = "bank-source";

function bankRecord(service: PlenifyService, id: string, over: Record<string, string> = {}) {
  service.store.setRow(Tables.sources, BANK_SOURCE, { sourceKind: SourceKind.BANK, account: "main", status: "active" });
  service.store.setRow(Tables.sourceRecords, id, {
    kind: SourceRecordKind.BANK,
    source: BANK_SOURCE,
    entryReference: id,
    bookingDate: "2026-03-10",
    amount: -50,
    currency: "EUR",
    description: "CARD PAYMENT COFFEE CORNER",
    transaction: "",
    dismissed: false,
    ...over,
  });
  return id;
}

function addLegacy(service: PlenifyService, over: Partial<Transaction> = {}) {
  const id = "legacy-t";
  service.addTransaction({
    id,
    accountId: "main",
    date: march(10),
    description: "Coffee corner",
    amount: 50,
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
    ...over,
  });
  recordLegacyTransactions(service);
  return id;
}

describe("Matching and the mark", () => {
  it("matches a marked Transaction with its bank record and keeps the mark, through undoing it", () => {
    const service = makeService();
    const id = addLegacy(service, { mark: TransactionMark.EXCLUDED });

    expect(matchNewRecord(service, bankRecord(service, "r1"))).toMatchObject({ outcome: "joined", transactionId: id });
    expect(markOf(service, id)).toBe(TransactionMark.EXCLUDED);

    const separated = undoMatch(service, id)!;
    expect(markOf(service, id)).toBe(TransactionMark.EXCLUDED);
    expect(markOf(service, separated)).toBeUndefined();
  });

  it("keeps the mark of the chosen Transaction and gives the joined one its own back on undo", () => {
    const service = makeService();
    const typed = add(service, { mark: TransactionMark.TRANSFER });
    const fromBank = add(service, { description: "CARD PAYMENT COFFEE CORNER", mark: TransactionMark.EXCLUDED });
    service.store.delRow(Tables.sourceRecords, `manual:${fromBank}`);
    bankRecord(service, "r1", { transaction: fromBank });
    markPossibleMatch(service, fromBank);

    expect(joinCandidate(service, fromBank, typed)).toBe(true);
    expect(markOf(service, typed)).toBe(TransactionMark.TRANSFER);

    joinRecord(service, bankRecord(service, "r2", { source: "other" }), typed, { automatic: true, candidates: [typed] });
    expect(markOf(service, typed)).toBe(TransactionMark.TRANSFER);
  });

  it("brings back the joined Transaction with its mark when an automatic match that absorbed it is undone", () => {
    const service = makeService();
    const legacy = addLegacy(service, { mark: TransactionMark.EXCLUDED });
    service.addTransaction({
      id: "bank-t",
      accountId: "main",
      date: march(10),
      description: "CARD PAYMENT COFFEE CORNER",
      amount: 50,
      transactionType: TransactionType.EXPENSE,
      mark: TransactionMark.TRANSFER,
      tags: [],
    });
    bankRecord(service, "r1", { transaction: "bank-t" });

    expect(matchEarlierBankRecords(service)).toBe(1);
    expect(markOf(service, "bank-t")).toBe(TransactionMark.TRANSFER);

    expect(undoMatch(service, "bank-t")).toBe(legacy);
    expect(markOf(service, "bank-t")).toBe(TransactionMark.TRANSFER);
    expect(markOf(service, legacy)).toBe(TransactionMark.EXCLUDED);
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
      name: "Main account",
      currency: "EUR",
      institution: "Demo Bank",
      kind: "Current",
    },
  ],
};

const entry: BankEntry = {
  externalId: "e1",
  accountId: "acc-1",
  bookingDate: "2026-03-10",
  amount: -50,
  currency: "EUR",
  description: "CARD PAYMENT COFFEE CORNER",
  counterparty: "Coffee corner",
  status: "booked",
};

const answer: BankSyncResponse = {
  syncedAt: "2026-03-12T10:00:00.000Z",
  accounts: [{ connectionId: "conn-1", accountId: "acc-1", transactions: [entry], complete: true }],
  errors: [],
};

describe("a Sync and the mark", () => {
  it("joins a marked Transaction and keeps the mark, also when the same record arrives again", () => {
    const service = makeService();
    const choices: AccountChoice[] = proposeAccounts(service, connection).map(() => ({
      bankAccountId: "acc-1",
      action: "addTo",
      accountId: "main",
    }));
    applyAccountChoices(service, connection, choices);
    const id = addLegacy(service, { mark: TransactionMark.TRANSFER });

    expect(applySync(service, answer)).toMatchObject({ joined: 1, created: 0 });
    applySync(service, answer);

    expect(service.store.getRowIds(Tables.transactions)).toEqual([id]);
    expect(markOf(service, id)).toBe(TransactionMark.TRANSFER);
  });
});

describe("an upload and the mark", () => {
  it("joins a marked Transaction and keeps the mark", () => {
    const service = makeService();
    const id = addLegacy(service, { mark: TransactionMark.EXCLUDED });
    const row = { date: march(10), amount: -50, description: "Coffee corner file row" };
    const importId = startImport(service, {
      accountId: "main",
      fileName: "statement.csv",
      fileHash: "hash",
      rows: [row],
      alreadySeenCount: 0,
    });

    const recordId = recordFileRow(service, importId, "row-1", row, id)!;
    joinRecord(service, recordId, id, { automatic: true, candidates: [id] });
    editTransactionByUser(service, { id, tags: ["c_food"], notes: "" });

    expect(markOf(service, id)).toBe(TransactionMark.EXCLUDED);
  });
});

describe("other writes and the mark", () => {
  it("keeps the mark when its Account is merged into another", () => {
    const service = makeService();
    const other = createAccount(service, { name: "Savings", kind: "Savings", currency: "EUR" });
    const id = add(service, { mark: TransactionMark.TRANSFER });

    expect(mergeAccounts(service, "main", other)).toBe(true);

    expect(service.getTransaction(id)).toMatchObject({ accountId: other, mark: TransactionMark.TRANSFER });
  });

  it("round-trips the mark through a Backup", async () => {
    const service = makeService();
    const id = add(service, { mark: TransactionMark.EXCLUDED });
    const restored = makeService();

    await restored.importDb(service.exportDb());

    expect(markOf(restored, id)).toBe(TransactionMark.EXCLUDED);
    expect(JSON.parse(restored.exportDb())[1].dataVersion).toBe(DATA_VERSION);
  });

  it("counts everything in a confirmed older Backup, which has no marks", async () => {
    const service = makeService();
    add(service);
    add(service, { amount: 30 });
    const [tables] = JSON.parse(service.exportDb());
    const older = JSON.stringify([tables, { dataVersion: 5 }]);
    const restored = makeService();

    await expect(restored.importDb(older)).rejects.toThrow("older version");
    await restored.importDb(older, { olderVersionConfirmed: true });

    expect(totalsOfMarch(restored).expense).toBe(80);
  });
});
