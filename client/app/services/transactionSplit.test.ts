/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import OverviewService from "./overview";
import ChartService from "./chart";
import { addManualTransaction } from "./sourceRecords";
import { editTransactionByUser } from "./userEdits";
import { SplitPart, Transaction, TransactionMark, TransactionType } from "../models/transaction";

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
