/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import OverviewService from "./overview";
import ChartService from "./chart";
import { addManualTransaction } from "./sourceRecords";
import { editTransactionByUser, isAmountAndTypeFixed } from "./userEdits";
import { createAccount, mergeAccounts } from "./accounts";
import { applyAccountChoices, applySync } from "./bankIngest";
import { recordFileRow, startImport } from "./fileImports";
import { joinRecord, undoMatchOfRecord } from "./matcher";
import { joinCandidate, markPossibleMatch } from "./matchesToReview";
import { historyOf } from "./transactionHistory";
import { SourceKind, SourceRecordKind } from "../models/sources";
import { DIFF_CATEGORY } from "../models/categories";
import type { BankConnection, BankSyncResponse } from "../bank/lib/wire";
import { hashItem, SplitPart, Transaction, TransactionMark, TransactionType } from "../models/transaction";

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
  service.categoryList = { c_default: { name: "Uncategorized", color: "#999999" } };
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999999" },
    c_food: { name: "Food", color: "#00ff00" },
    c_out: { name: "Restaurants", color: "#0000ff" },
    c_pay: { name: "Pay", color: "#ffff00" },
  });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  return service;
}

const add = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  addManualTransaction(service, {
    accountId: "main",
    date: march(10),
    description: "Dinner",
    amount: 100,
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
    ...over,
  });

const part = (id: string, amount: number, categories: string[] = [], excluded = false): SplitPart => ({
  id,
  amount,
  categories,
  excluded,
});

const dinnerParts = () => [part("p1", 50, ["c_out"]), part("p2", 50, [], true)];

const split = (service: PlenifyService, id: string, parts: SplitPart[] = dinnerParts()) =>
  editTransactionByUser(service, { id, split: parts });

const ofMarch = (service: PlenifyService) =>
  service.getTransactionsByRangeDate(march(1).toISOString(), march(31).toISOString());

function totalsOfMarch(service: PlenifyService) {
  const overview = new OverviewService(ofMarch(service).ALL);
  const chart = new ChartService(ofMarch(service).EXPENSE, service.getCategories());
  chart.createSeries();
  return {
    expense: overview.getTotalExpense(),
    byCategory: Object.fromEntries(
      Object.entries(overview.getTransactionsByCategoryAndMonth()).map(([id, { month }]) => [id, month["202603"]?.amount])
    ),
    charted: chart.getTotal(),
    slices: chart.getSeries(0).map(({ label, amount }) => [label, amount]),
  };
}

const whole = {
  expense: 100,
  byCategory: { c_food: -100 },
  charted: 100,
  slices: [["Food", 100]],
};

describe("a split Transaction and the totals", () => {
  it("counts only the parts that are not Excluded, under their own Categories", () => {
    const service = makeService();
    const dinner = add(service);
    expect(totalsOfMarch(service)).toEqual(whole);

    split(service, dinner);

    expect(totalsOfMarch(service)).toEqual({
      expense: 50,
      byCategory: { c_out: -50 },
      charted: 50,
      slices: [["Restaurants", 50]],
    });
    expect(service.getTransaction(dinner)).toMatchObject({ amount: 100, tags: ["c_food"], split: dinnerParts().map(
      (each) => (each.categories.length ? each : { ...each, categories: ["c_default"] })
    ) });
  });

  it("leaves every total as it was once the Split is undone", () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner);

    split(service, dinner, []);

    expect(totalsOfMarch(service)).toEqual(whole);
    expect(service.getTransaction(dinner)!.split).toBeUndefined();
    expect(service.store.getRowIds(Tables.parts)).toEqual([]);
  });

  it("falls into the Default category once undone when it had no Categories", () => {
    const service = makeService();
    const dinner = add(service, { tags: [], split: dinnerParts() });

    split(service, dinner, []);

    expect(service.getTransaction(dinner)!.tags).toEqual(["c_default"]);
  });
});

describe("parts that do not add up", () => {
  const thirds = [part("a", 33.33), part("b", 33.33), part("c", 33.34)];

  it("saves 100 split into 33.33, 33.33 and 33.34", () => {
    const service = makeService();
    const dinner = add(service);

    split(service, dinner, thirds);

    expect(service.getTransaction(dinner)!.split).toHaveLength(3);
  });

  it.each([
    ["short by a cent", [part("a", 50), part("b", 49.99)]],
    ["over by a cent", [part("a", 50), part("b", 50.01)]],
    ["a single part", [part("a", 100)]],
    ["a part of zero", [part("a", 100), part("b", 0)]],
    ["a negative part", [part("a", 110), part("b", -10)]],
  ])("refuses a Split with %s, on creation and on a later edit", (_, parts) => {
    const service = makeService();
    const dinner = add(service);

    expect(() => split(service, dinner, parts)).toThrow();
    expect(() => add(service, { split: parts })).toThrow();
    expect(service.store.getRowIds(Tables.transactions)).toEqual([dinner]);
    expect(service.store.getRowIds(Tables.parts)).toEqual([]);

    split(service, dinner);
    expect(() => split(service, dinner, parts)).toThrow();
    expect(service.getTransaction(dinner)!.split!.map(({ amount }) => amount)).toEqual([50, 50]);
  });

  it("refuses a new amount unless the parts are adjusted in the same save", () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner);

    expect(() => editTransactionByUser(service, { id: dinner, amount: 120 })).toThrow();
    expect(service.getTransaction(dinner)!.amount).toBe(100);

    editTransactionByUser(service, { id: dinner, amount: 120, split: [part("p1", 70), part("p2", 50)] });
    expect(service.getTransaction(dinner)).toMatchObject({ amount: 120 });
  });

  it("keeps a split Transaction without a mark, and a marked one unsplit", () => {
    const service = makeService();
    const dinner = add(service);
    const marked = add(service, { mark: TransactionMark.EXCLUDED });
    split(service, dinner);

    expect(() => editTransactionByUser(service, { id: dinner, mark: TransactionMark.TRANSFER })).toThrow();
    expect(() => split(service, marked)).toThrow();

    editTransactionByUser(service, { id: marked, mark: "", split: [part("m1", 50), part("m2", 50)] });
    expect(service.getTransaction(marked)!.split).toHaveLength(2);
  });
});

describe("the overview's month drill-down", () => {
  const cellsOfFood = (service: PlenifyService) => new OverviewService(ofMarch(service).ALL).getTransactionsByCategoryAndMonth().c_food;

  const listed = (cell: hashItem) => cell.transactionsByType.ALL.map(({ id, amount }) => [id, amount]);

  it("lists a split Transaction once in a cell, for what it adds to it", () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner, [part("a", 33.33, ["c_food"]), part("b", 33.33, ["c_food"]), part("c", 33.34, ["c_out"])]);

    expect(listed(cellsOfFood(service).month["202603"])).toEqual([[dinner, 66.66]]);
  });

  it("lists in the uncategorized rest of a Category only the parts without a second one", () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner, [part("a", 30, ["c_food"]), part("b", 70, ["c_food", "c_out"])]);
    const food = cellsOfFood(service);

    expect(listed(food.month["202603"])).toEqual([[dinner, 100]]);
    expect(listed(food.children.c_out.month["202603"])).toEqual([[dinner, 70]]);
    expect(listed(food.children[DIFF_CATEGORY].month["202603"])).toEqual([[dinner, 30]]);
    expect(food.children[DIFF_CATEGORY].month["202603"].amount).toBe(-30);
  });

  it("adds no uncategorized rest for the error of adding floats", () => {
    const service = makeService();
    const dinner = add(service, { amount: 0.3 });
    split(service, dinner, [part("a", 0.1, ["c_food", "c_out"]), part("b", 0.2, ["c_food", "c_pay"])]);

    expect(Object.keys(cellsOfFood(service).children)).toEqual(["c_out", "c_pay"]);
  });
});

describe("the Change history of a Split", () => {
  const historyOfSplit = (service: PlenifyService, id: string) =>
    historyOf(service, id).map(({ fields }) =>
      fields.map(({ field, from, to, restorable }) => [field, amountsOf(from), amountsOf(to), restorable])
    );
  const amountsOf = (value: unknown) => (Array.isArray(value) ? value.map((each: SplitPart) => each.amount) : value);

  it("has one Change for splitting, one for editing the parts and one for undoing it", () => {
    const service = makeService();
    const dinner = add(service);

    split(service, dinner);
    split(service, dinner, [part("p1", 60, ["c_out"]), part("p2", 40, [], true)]);
    split(service, dinner, []);

    expect(historyOfSplit(service, dinner)).toEqual([
      [["split", [60, 40], "", false]],
      [["split", [50, 50], [60, 40], false]],
      [["split", "", [50, 50], false]],
    ]);
  });

  it("writes no Change when the parts are saved as they were", () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner);

    split(service, dinner);

    expect(historyOf(service, dinner)).toHaveLength(1);
  });

  it("offers no restore that would break the Split", () => {
    const service = makeService();
    const dinner = add(service);
    editTransactionByUser(service, { id: dinner, amount: 120, tags: ["c_out"] });
    editTransactionByUser(service, { id: dinner, mark: TransactionMark.EXCLUDED });
    editTransactionByUser(service, { id: dinner, mark: "" });
    split(service, dinner, [part("p1", 70), part("p2", 50)]);

    const restorable = historyOf(service, dinner).flatMap(({ fields }) => fields.filter((each) => each.restorable));

    expect(restorable).toEqual([]);
  });
});

const BANK_SOURCE = "bank-source";

function bankRecord(service: PlenifyService, id: string, over: Record<string, string | number> = {}) {
  service.store.setRow(Tables.sources, BANK_SOURCE, { sourceKind: SourceKind.BANK, account: "main", status: "active" });
  service.store.setRow(Tables.sourceRecords, id, {
    kind: SourceRecordKind.BANK,
    source: BANK_SOURCE,
    entryReference: id,
    bookingDate: "2026-03-10",
    amount: -100,
    currency: "EUR",
    description: "CARD PAYMENT DINNER",
    transaction: "",
    dismissed: false,
    ...over,
  });
  return id;
}

const fromBank = (service: PlenifyService, over: Partial<Transaction> = {}) => {
  const id = add(service, over);
  service.store.delRow(Tables.sourceRecords, `manual:${id}`);
  bankRecord(service, `bank-of-${id}`, { transaction: id });
  return id;
};

const amountsOfParts = (service: PlenifyService, id: string) => service.getTransaction(id)?.split?.map(({ amount }) => amount);

describe("the amount and type of a Transaction", () => {
  it.each([SourceRecordKind.BANK, SourceRecordKind.FILE])("can't be edited once it has a %s record", (kind) => {
    const service = makeService();
    const dinner = fromBank(service);
    service.store.setCell(Tables.sourceRecords, `bank-of-${dinner}`, "kind", kind);

    expect(isAmountAndTypeFixed(service, dinner)).toBe(true);
    expect(() => editTransactionByUser(service, { id: dinner, amount: 90 })).toThrow();
    expect(() => editTransactionByUser(service, { id: dinner, transactionType: TransactionType.INCOME })).toThrow();
    editTransactionByUser(service, { id: dinner, amount: 100, notes: "Kept" });
    expect(service.getTransaction(dinner)).toMatchObject({ amount: 100, notes: "Kept" });
  });

  it.each([
    ["typed by hand", (service: PlenifyService) => add(service)],
    [
      "from before Sources",
      (service: PlenifyService) => {
        const id = add(service);
        service.store.setCell(Tables.sourceRecords, `manual:${id}`, "kind", SourceRecordKind.LEGACY);
        return id;
      },
    ],
  ])("stay editable on one %s", (_, create) => {
    const service = makeService();
    const dinner = create(service);

    editTransactionByUser(service, { id: dinner, amount: 90, transactionType: TransactionType.INCOME });

    expect(service.getTransaction(dinner)).toMatchObject({ amount: 90, transactionType: TransactionType.INCOME });
  });

  it.each([
    ["amount", (service: PlenifyService, id: string) => service.store.delCell(Tables.transactions, id, "amount")],
    ["type", (service: PlenifyService, id: string) => service.store.setCell(Tables.transactions, id, "transactionType", "?")],
  ])("can be fixed on one from the bank whose %s is missing or invalid", (_, breakIt) => {
    const service = makeService();
    const dinner = fromBank(service);
    breakIt(service, dinner);

    expect(isAmountAndTypeFixed(service, dinner)).toBe(false);
    editTransactionByUser(service, { id: dinner, amount: 100, transactionType: TransactionType.EXPENSE });
    expect(service.getTransaction(dinner)).toMatchObject({ amount: 100, transactionType: TransactionType.EXPENSE });
  });
});

describe("a Match and a Split", () => {
  it("keeps the Split of the chosen Transaction and gives the joined one its own back on undo", () => {
    const service = makeService();
    const typed = add(service);
    service.store.setCell(Tables.sourceRecords, `manual:${typed}`, "kind", SourceRecordKind.LEGACY);
    const waiting = fromBank(service, { description: "CARD PAYMENT DINNER" });
    split(service, typed, [part("t1", 80), part("t2", 20)]);
    split(service, waiting, [part("w1", 70), part("w2", 30)]);
    markPossibleMatch(service, waiting);

    expect(joinCandidate(service, waiting, typed)).toBe(true);
    expect(amountsOfParts(service, typed)).toEqual([80, 20]);
    expect(totalsOfMarch(service).expense).toBe(100);

    const separated = undoMatchOfRecord(service, `bank-of-${waiting}`)!;
    expect(separated).toBe(waiting);
    expect(amountsOfParts(service, typed)).toEqual([80, 20]);
    expect(amountsOfParts(service, waiting)).toEqual([70, 30]);
  });

  it("removes the parts of a joined Transaction when the one that stayed is deleted", () => {
    const service = makeService();
    const typed = add(service);
    const waiting = fromBank(service, { description: "CARD PAYMENT DINNER" });
    split(service, typed);
    split(service, waiting, [part("w1", 70), part("w2", 30)]);
    markPossibleMatch(service, waiting);
    joinCandidate(service, waiting, typed);

    service.deleteTransaction(typed);

    expect(service.store.getRowIds(Tables.parts)).toEqual([]);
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

const answer: BankSyncResponse = {
  syncedAt: "2026-03-12T10:00:00.000Z",
  accounts: [
    {
      connectionId: "conn-1",
      accountId: "acc-1",
      complete: true,
      transactions: [
        {
          externalId: "e1",
          accountId: "acc-1",
          bookingDate: "2026-03-10",
          amount: -100,
          currency: "EUR",
          description: "CARD PAYMENT DINNER",
          counterparty: "Dinner",
          status: "booked",
        },
      ],
    },
  ],
  errors: [],
};

describe("other writes and a Split", () => {
  const legacySplit = (service: PlenifyService) => {
    const id = add(service);
    service.store.setCell(Tables.sourceRecords, `manual:${id}`, "kind", SourceRecordKind.LEGACY);
    split(service, id);
    return id;
  };

  it("keeps it when a Sync joins the Transaction", () => {
    const service = makeService();
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "addTo", accountId: "main" }]);
    const dinner = legacySplit(service);

    expect(applySync(service, answer)).toMatchObject({ joined: 1, created: 0 });
    applySync(service, answer);

    expect(amountsOfParts(service, dinner)).toEqual([50, 50]);
  });

  it("keeps it when an upload joins the Transaction", () => {
    const service = makeService();
    const dinner = legacySplit(service);
    const row = { date: march(10), amount: -100, description: "Dinner file row" };
    const importId = startImport(service, {
      accountId: "main",
      fileName: "statement.csv",
      fileHash: "hash",
      rows: [row],
      alreadySeenCount: 0,
    });

    const recordId = recordFileRow(service, importId, "row-1", row, dinner)!;
    joinRecord(service, recordId, dinner, { automatic: true, candidates: [dinner] });

    expect(amountsOfParts(service, dinner)).toEqual([50, 50]);
  });

  it("keeps it when its Account is merged into another", () => {
    const service = makeService();
    const other = createAccount(service, { name: "Savings", kind: "Savings", currency: "EUR" });
    const dinner = add(service);
    split(service, dinner);

    mergeAccounts(service, "main", other);

    expect(amountsOfParts(service, dinner)).toEqual([50, 50]);
  });

  it("keeps the parts through a Backup", async () => {
    const service = makeService();
    const dinner = add(service);
    split(service, dinner);
    const restored = makeService();

    await restored.importDb(service.exportDb());

    expect(restored.getTransaction(dinner)!.split).toEqual(service.getTransaction(dinner)!.split);
  });

  it("leaves no parts behind when the Transaction is deleted", () => {
    const service = makeService();
    const dinner = add(service);
    const kept = add(service);
    split(service, dinner);
    split(service, kept, [part("k1", 60), part("k2", 40)]);

    service.deleteTransaction(dinner);

    expect(service.store.getRowIds(Tables.parts)).toEqual(["k1", "k2"]);
  });
});
