/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import OverviewService from "./overview";
import { addManualTransaction } from "./sourceRecords";
import { changesOf } from "./changeHistory";
import {
  expensesToReimburse,
  givenBackOf,
  lockedPartsOf,
  reimburse,
  reimbursablePartsOf,
  reimbursementsOf,
  undoReimbursement,
} from "./reimbursements";
import { accountsToMirrorIn, linkTransfer, otherSideCandidates, otherSideOf } from "./linkedTransactions";
import { editTransactionByUser } from "./userEdits";
import { historyOf, restoreValue } from "./transactionHistory";
import { deleteTransactions, moveTransactionsToAccount } from "./transactionsNeedingAttention";
import { mergeAccounts } from "./accounts";
import { deleteLegacyAccountTransactions } from "./legacyAccounts";
import { applyAccountChoices, applySync } from "./bankIngest";
import { recordFileRow, startImport } from "./fileImports";
import { detachRecord, joinRecord, matchEarlierBankRecords, releaseJoinedRecord, undoMatch, undoMatchOfRecord } from "./matcher";
import { joinCandidate, markPossibleMatch, matchesToReview } from "./matchesToReview";
import { Transaction, TransactionMark, TransactionType } from "../models/transaction";
import { SourceRecordKind } from "../models/sources";
import type { BankSyncResponse } from "../bank/lib/wire";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({
    getStore: () => store,
    save: async () => undefined,
  }),
}));

const march = (day: number) => new Date(2026, 2, day);
const april = (day: number) => new Date(2026, 3, day);

function makeService() {
  const service = new PlenifyService();
  service.defaultCategoryId = "c_default";
  service.store.setTable(Tables.categories, {
    c_default: { name: "Uncategorized", color: "#999999" },
    c_food: { name: "Restaurants", color: "#00ff00" },
    c_home: { name: "Home", color: "#0000ff" },
  });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  service.store.setRow(Tables.accounts, "cash", { name: "Cash", kind: "Cash", currency: "EUR" });
  return service;
}

const add = (service: PlenifyService, over: Partial<Transaction> = {}) =>
  addManualTransaction(service, {
    accountId: "main",
    date: march(10),
    description: "Invented dinner",
    amount: 100,
    transactionType: TransactionType.EXPENSE,
    tags: ["c_food"],
    ...over,
  });

const addPayment = (service: PlenifyService, amount: number, over: Partial<Transaction> = {}) =>
  add(service, {
    description: "Invented share",
    amount,
    date: april(2),
    transactionType: TransactionType.INCOME,
    ...over,
  });

const totals = (service: PlenifyService, from: Date, to: Date) => {
  const overview = new OverviewService(service.getTransactionsByRangeDate(from.toISOString(), to.toISOString()).ALL);
  return { income: overview.getTotalIncome(), expense: overview.getTotalExpense() };
};
const marchTotals = (service: PlenifyService) => totals(service, march(1), march(31));
const aprilTotals = (service: PlenifyService) => totals(service, april(1), april(30));
const allTotals = (service: PlenifyService) => totals(service, march(1), april(30));

const partsShown = (service: PlenifyService, id: string) =>
  service.getTransaction(id)?.split?.map(({ amount, excluded }) => (excluded ? `-${amount}` : `${amount}`));

const stateOf = (service: PlenifyService, id: string) => {
  const { mark, split, tags, amount } = service.getTransaction(id)!;
  return { mark, split, tags, amount };
};

const whole = (transaction: string) => ({ transaction, part: "" });

const firstPartOf = (service: PlenifyService, id: string) => ({
  transaction: id,
  part: service.getTransaction(id)?.split?.find((part) => !part.excluded)?.id ?? "",
});

const fromBeforeSources = (service: PlenifyService, id: string) =>
  service.store.setCell(Tables.sourceRecords, `manual:${id}`, "kind", SourceRecordKind.LEGACY);

const link = (service: PlenifyService, payment: string, expense: string) =>
  reimburse(service, firstPartOf(service, payment), firstPartOf(service, expense));

const linkIdOf = (service: PlenifyService, payment: string) => reimbursementsOf(service, payment)[0].id;

const undo = (service: PlenifyService, payment: string) => undoReimbursement(service, linkIdOf(service, payment));

function dinnerWithThreePayments() {
  const service = makeService();
  const dinner = add(service);
  const payments = [25, 25, 25].map((amount) => addPayment(service, amount));
  return { service, dinner, payments };
}

const permutations = <T>(items: T[]): T[][] =>
  items.length < 2
    ? [items]
    : items.flatMap((item, index) =>
        permutations(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest])
      );

describe("money given back for an expense", () => {
  it("lowers the expense in its own month, payment by payment, and counts none of it as income", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    const table = [
      { parts: undefined, expense: 100, income: 75 },
      { parts: ["75", "-25"], expense: 75, income: 50 },
      { parts: ["50", "-25", "-25"], expense: 50, income: 25 },
      { parts: ["25", "-25", "-25", "-25"], expense: 25, income: 0 },
    ];
    table.forEach(({ parts, expense, income }, step) => {
      if (step) expect(link(service, payments[step - 1], dinner)).toBe(true);
      expect(partsShown(service, dinner)).toEqual(parts);
      expect(marchTotals(service)).toEqual({ income: 0, expense });
      expect(aprilTotals(service)).toEqual({ income, expense: 0 });
      expect(givenBackOf(service, dinner)).toBe(step * 25);
    });
    for (const part of service.getTransaction(dinner)!.split!) expect(part.categories).toEqual(["c_food"]);
    for (const payment of payments) expect(service.getTransaction(payment)?.mark).toBe(TransactionMark.EXCLUDED);
  });

  it("excludes both whole, splitting neither, when the amounts are equal", () => {
    const service = makeService();
    const expense = add(service, { amount: 30 });
    const payment = addPayment(service, 30);

    link(service, payment, expense);

    for (const id of [expense, payment]) {
      expect(service.getTransaction(id)).toMatchObject({ mark: TransactionMark.EXCLUDED });
      expect(partsShown(service, id)).toBeUndefined();
    }
    expect(allTotals(service)).toEqual({ income: 0, expense: 0 });
  });

  it("splits only the payment when it is the larger, and counts the rest as income", () => {
    const service = makeService();
    const expense = add(service, { amount: 30 });
    const payment = addPayment(service, 35, { tags: ["c_home"] });

    link(service, payment, expense);

    expect(service.getTransaction(expense)?.mark).toBe(TransactionMark.EXCLUDED);
    expect(partsShown(service, payment)).toEqual(["5", "-30"]);
    expect(service.getTransaction(payment)!.split![0].categories).toEqual(["c_home"]);
    expect(allTotals(service)).toEqual({ income: 5, expense: 0 });
    expect(givenBackOf(service, expense)).toBe(30);
  });

  it("repays three expenses with one payment split into their amounts", () => {
    const service = makeService();
    const expenses = [50, 40, 20].map((amount) => add(service, { amount }));
    const payment = addPayment(service, 30);
    editTransactionByUser(service, {
      id: payment,
      split: ["a", "b", "c"].map((id) => ({ id, amount: 10, categories: [], excluded: false })),
    });

    expenses.forEach((expense, index) => reimburse(service, { transaction: payment, part: "abc"[index] }, whole(expense)));

    expect(expenses.map((expense) => partsShown(service, expense))).toEqual([
      ["40", "-10"],
      ["30", "-10"],
      ["10", "-10"],
    ]);
    expect(partsShown(service, payment)).toEqual(["-10", "-10", "-10"]);
    expect(allTotals(service)).toEqual({ income: 0, expense: 80 });
  });

  it.each([
    ["marked whole", 40, ["-15", "-25"]],
    ["marked whole, equal", 25, undefined],
  ])("does not lower an expense excluded on paying again, %s", (_, amount, parts) => {
    const service = makeService();
    const expense = add(service, { amount, mark: TransactionMark.EXCLUDED });
    const payment = addPayment(service, 25);
    const before = stateOf(service, expense);

    expect(link(service, payment, expense)).toBe(true);

    expect(partsShown(service, expense)).toEqual(parts);
    expect(allTotals(service)).toEqual({ income: 0, expense: 0 });
    expect(givenBackOf(service, expense)).toBe(25);

    undo(service, payment);

    expect(stateOf(service, expense)).toEqual(before);
    expect(allTotals(service)).toEqual({ income: 25, expense: 0 });
  });

  it("links a part excluded on paying without subtracting, the rest of a larger payment counting", () => {
    const service = makeService();
    const expense = add(service);
    editTransactionByUser(service, {
      id: expense,
      split: [
        { id: "mine", amount: 60, categories: ["c_food"], excluded: false },
        { id: "theirs", amount: 40, categories: ["c_food"], excluded: true },
      ],
    });
    const before = stateOf(service, expense);
    const payment = addPayment(service, 45);

    reimburse(service, whole(payment), { transaction: expense, part: "theirs" });

    expect(stateOf(service, expense)).toEqual(before);
    expect(partsShown(service, payment)).toEqual(["5", "-40"]);
    expect(allTotals(service)).toEqual({ income: 5, expense: 60 });

    undo(service, payment);

    expect(stateOf(service, expense)).toEqual(before);
    expect(partsShown(service, payment)).toBeUndefined();
    expect(service.getTransaction(payment)?.mark).toBeUndefined();
  });

  it("divides only the chosen part of a split expense", () => {
    const service = makeService();
    const expense = add(service);
    editTransactionByUser(service, {
      id: expense,
      split: [
        { id: "food", amount: 60, categories: ["c_food"], excluded: false },
        { id: "home", amount: 40, categories: ["c_home"], excluded: false },
      ],
    });
    const before = stateOf(service, expense);
    const payment = addPayment(service, 25);

    reimburse(service, whole(payment), { transaction: expense, part: "home" });

    expect(partsShown(service, expense)).toEqual(["60", "15", "-25"]);
    expect(service.getTransaction(expense)!.split![2].categories).toEqual(["c_home"]);

    undo(service, payment);

    expect(stateOf(service, expense)).toEqual(before);
  });
});

describe("what can reimburse and be reimbursed", () => {
  it("offers a counted incoming Transaction, or each counted part of one", () => {
    const service = makeService();
    const payment = addPayment(service, 30);
    const excluded = addPayment(service, 30, { mark: TransactionMark.EXCLUDED });
    const expense = add(service);

    expect(reimbursablePartsOf(service, payment)).toEqual([{ part: "", amount: 30 }]);
    expect(reimbursablePartsOf(service, excluded)).toEqual([]);
    expect(reimbursablePartsOf(service, expense)).toEqual([]);

    editTransactionByUser(service, {
      id: payment,
      split: [
        { id: "a", amount: 10, categories: [], excluded: false },
        { id: "b", amount: 20, categories: [], excluded: true },
      ],
    });

    expect(reimbursablePartsOf(service, payment)).toEqual([{ part: "a", amount: 10 }]);
  });

  it("offers the parts that count and those excluded on paying that have no link", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    const choices = () => expensesToReimburse(service, whole(payments[1]))[0].choices;
    expect(choices()).toMatchObject([{ part: "", amount: 100, excluded: false }]);

    link(service, payments[0], dinner);

    expect(choices()).toMatchObject([{ amount: 75, excluded: false }]);
  });

  it("finds expenses by description, date or amount, in the same currency and never across Sample data", () => {
    const service = makeService();
    const dinner = add(service);
    const taxi = add(service, { description: "Invented taxi", amount: 12.5, date: march(3) });
    add(service, { description: "Sample dinner", sample: true });
    add(service, { description: "Foreign dinner", currency: "USD" as Transaction["currency"] });
    add(service, { description: "Invented transfer", mark: TransactionMark.TRANSFER });
    const payment = addPayment(service, 25);
    const found = (search: string) =>
      expensesToReimburse(service, whole(payment), search).map(({ transaction }) => transaction.id);

    expect(found("")).toEqual([dinner, taxi]);
    expect(found("TAXI")).toEqual([taxi]);
    expect(found("12,50")).toEqual([taxi]);
    expect(found("12.5")).toEqual([taxi]);
    expect(found(march(3).toLocaleDateString())).toEqual([taxi]);
    expect(found("2026-03-10")).toEqual([dinner]);
    expect(found("100")).toEqual([dinner]);
  });

  it("refuses what is not offered", () => {
    const service = makeService();
    const sample = add(service, { sample: true });
    const foreign = add(service, { currency: "USD" as Transaction["currency"] });
    const transfer = add(service, { mark: TransactionMark.TRANSFER });
    const income = addPayment(service, 100);
    const payment = addPayment(service, 25);

    for (const expense of [sample, foreign, transfer, income]) {
      expect(reimburse(service, whole(payment), whole(expense))).toBe(false);
    }
    expect(service.getTransaction(payment)?.mark).toBeUndefined();
    expect(service.store.getRowCount(Tables.links)).toBe(0);
  });

  it("keeps a reimbursed Transaction out of the Transfers", () => {
    const service = makeService();
    service.store.setRow(Tables.accounts, "card", { name: "Card", kind: "Card", currency: "EUR" });
    const expense = add(service, { amount: 30 });
    const payment = addPayment(service, 30);
    const other = addPayment(service, 30, { accountId: "card" });
    link(service, payment, expense);

    expect(accountsToMirrorIn(service, expense)).toEqual([]);
    expect(otherSideCandidates(service, expense)).toEqual([]);
    expect(linkTransfer(service, expense, other)).toBe(false);
  });
});

describe("undoing a reimbursement", () => {
  it("leaves the other payments of the same expense standing", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    payments.forEach((payment) => link(service, payment, dinner));
    const others = [payments[0], payments[2]].map((payment) => reimbursementsOf(service, payment)[0]);

    undo(service, payments[1]);

    expect(partsShown(service, dinner)).toEqual(["50", "-25", "-25"]);
    expect(marchTotals(service).expense).toBe(50);
    expect([payments[0], payments[2]].map((payment) => reimbursementsOf(service, payment)[0])).toEqual(others);
    expect(service.getTransaction(payments[1])?.mark).toBeUndefined();
    expect(givenBackOf(service, dinner)).toBe(50);
  });

  it.each(permutations([0, 1, 2, 3]).map((order) => [order.join(""), order]))(
    "leaves everything as before when undone in the order %s, the last payment taking what was left",
    (_, order) => {
      const service = makeService();
      const dinner = add(service);
      const payments = [25, 25, 25, 25].map((amount) => addPayment(service, amount));
      const before = [dinner, ...payments].map((id) => stateOf(service, id));
      payments.forEach((payment) => link(service, payment, dinner));
      expect(allTotals(service)).toEqual({ income: 0, expense: 0 });

      (order as number[]).forEach((index, undone) => {
        undo(service, payments[index]);
        expect(allTotals(service)).toEqual({ income: 25 * (undone + 1), expense: 25 * (undone + 1) });
      });

      expect([dinner, ...payments].map((id) => stateOf(service, id))).toEqual(before);
      expect(service.store.getRowCount(Tables.parts)).toBe(0);
      expect(service.store.getRowCount(Tables.links)).toBe(0);
    }
  );

  it.each(permutations([0, 1, 2]).map((order) => [order.join(""), order]))(
    "leaves a Split made before as it was, in the order %s",
    (_, order) => {
      const service = makeService();
      const expense = add(service);
      editTransactionByUser(service, {
        id: expense,
        split: [
          { id: "food", amount: 60, categories: ["c_food"], excluded: false },
          { id: "home", amount: 40, categories: ["c_home"], excluded: false },
        ],
      });
      const payments = [20, 40, 5].map((amount) => addPayment(service, amount));
      const before = [expense, ...payments].map((id) => stateOf(service, id));
      reimburse(service, whole(payments[0]), { transaction: expense, part: "food" });
      reimburse(service, whole(payments[1]), { transaction: expense, part: "food" });
      reimburse(service, whole(payments[2]), { transaction: expense, part: "home" });
      expect(marchTotals(service).expense).toBe(35);

      (order as number[]).forEach((index) => undo(service, payments[index]));

      expect([expense, ...payments].map((id) => stateOf(service, id))).toEqual(before);
    }
  );

  it("keeps the totals right when the rest of a Split was edited meanwhile", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);
    const [rest, repaid] = service.getTransaction(dinner)!.split!;
    editTransactionByUser(service, {
      id: dinner,
      split: [
        { id: "new-a", amount: 50, categories: ["c_food"], excluded: false },
        { id: "new-b", amount: 25, categories: ["c_home"], excluded: false },
        repaid,
      ],
    });
    expect(rest).toBeDefined();

    undo(service, payments[0]);

    expect(partsShown(service, dinner)).toEqual(["50", "25", "25"]);
    expect(marchTotals(service).expense).toBe(100);
  });

  it("writes one Change on each side under one action id, both ways", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);
    undo(service, payments[0]);

    const [linked, undone] = changesOf(service, dinner);
    const [paymentLinked, paymentUndone] = changesOf(service, payments[0]);
    expect([linked.action, undone.action]).toEqual(["reimburse", "undoReimbursement"]);
    expect([paymentLinked.action, paymentUndone.action]).toEqual(["reimburse", "undoReimbursement"]);
    expect(paymentLinked.actionId).toBe(linked.actionId);
    expect(paymentUndone.actionId).toBe(undone.actionId);
    expect(undone.actionId).not.toBe(linked.actionId);
    expect(changesOf(service, dinner)).toHaveLength(2);
  });

  it("is offered in the History of both sides while the link stands", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);
    const undoableIn = (id: string) => historyOf(service, id).filter((entry) => entry.reimbursementId);

    expect(undoableIn(dinner)).toHaveLength(1);
    expect(undoableIn(payments[0])).toHaveLength(1);

    undoReimbursement(service, undoableIn(dinner)[0].reimbursementId!);

    expect(undoableIn(dinner)).toEqual([]);
    expect(undoableIn(payments[0])).toEqual([]);
  });
});

describe("the History of a Transaction split by hand and then linked", () => {
  it("is shown, offering no restore of the Split", () => {
    const service = makeService();
    const expense = add(service, { amount: 10 });
    const payment = addPayment(service, 30);
    editTransactionByUser(service, {
      id: payment,
      split: ["a", "b", "c"].map((id) => ({ id, amount: 10, categories: [], excluded: false })),
    });
    reimburse(service, { transaction: payment, part: "a" }, whole(expense));

    expect(historyOf(service, payment).flatMap((entry) => entry.fields.filter((field) => field.restorable))).toEqual([]);
  });
});

describe("searching by an amount written with thousands", () => {
  it.each(["1000,50", "1.000,50", "1,000.50"])("finds it as %s", (search) => {
    const service = makeService();
    const expense = add(service, { amount: 1000.5 });

    expect(expensesToReimburse(service, whole(addPayment(service, 25)), search)[0]?.transaction.id).toBe(expense);
  });
});

describe("a part held by a reimbursement", () => {
  const REFUSAL = /Undo the reimbursement/;

  function partlyRepaid() {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);
    const [rest, held] = service.getTransaction(dinner)!.split!;
    return { service, dinner, payment: payments[0], rest, held };
  }

  it("is named as locked", () => {
    const { service, dinner, payment, held } = partlyRepaid();

    expect([...lockedPartsOf(service, dinner)]).toEqual([held.id]);
    expect([...lockedPartsOf(service, payment)]).toEqual([""]);
  });

  it.each<[string, (held: NonNullable<Transaction["split"]>[number], rest: NonNullable<Transaction["split"]>[number]) => NonNullable<Transaction["split"]>]>([
    ["counted again", (held, rest) => [rest, { ...held, excluded: false }]],
    ["given another amount", (held, rest) => [{ ...rest, amount: 70 }, { ...held, amount: 30 }]],
    ["given other Categories", (held, rest) => [rest, { ...held, categories: ["c_home"] }]],
    ["removed", (held, rest) => [rest, { ...held, id: "other" }]],
    ["undone with the whole Split", () => []],
  ])("can't be %s in a Split editor", (_, changed) => {
    const { service, dinner, held, rest } = partlyRepaid();
    const before = stateOf(service, dinner);

    expect(() => editTransactionByUser(service, { id: dinner, split: changed(held, rest) })).toThrow(REFUSAL);
    expect(stateOf(service, dinner)).toEqual(before);
  });

  it("lets the other parts be edited", () => {
    const { service, dinner, held, rest } = partlyRepaid();

    editTransactionByUser(service, {
      id: dinner,
      split: [{ ...rest, amount: 70, categories: ["c_home"] }, held, { id: "more", amount: 5, categories: [], excluded: false }],
    });

    expect(partsShown(service, dinner)).toEqual(["70", "-25", "5"]);
  });

  it.each([
    ["its mark removed", { mark: "" as const }],
    ["marked a Transfer", { mark: TransactionMark.TRANSFER }],
    ["another amount", { amount: 24 }],
    ["another type", { transactionType: TransactionType.EXPENSE }],
    ["a Split", { split: [1, 2].map((n) => ({ id: `p${n}`, amount: 12.5, categories: [], excluded: true })) }],
  ])("can't give a whole Transaction %s", (_, changes) => {
    const { service, payment } = partlyRepaid();
    const before = stateOf(service, payment);

    expect(() => editTransactionByUser(service, { id: payment, ...changes })).toThrow();
    expect(() => service.updateTransaction({ id: payment, ...changes })).toThrow();
    expect(stateOf(service, payment)).toEqual(before);
  });

  it("saves the edit form's unchanged values, and other fields", () => {
    const { service, payment } = partlyRepaid();

    editTransactionByUser(service, {
      id: payment,
      amount: 25,
      transactionType: TransactionType.INCOME,
      mark: TransactionMark.EXCLUDED,
      split: [],
      description: "Invented thanks",
      tags: ["c_home"],
      date: april(9),
    });

    expect(service.getTransaction(payment)).toMatchObject({ description: "Invented thanks", tags: ["c_home"] });
  });

  it("is not brought back by restoring an earlier value", () => {
    const service = makeService();
    const expense = add(service, { amount: 30 });
    editTransactionByUser(service, { id: expense, mark: TransactionMark.EXCLUDED });
    editTransactionByUser(service, { id: expense, amount: 25 });
    editTransactionByUser(service, { id: expense, transactionType: TransactionType.INCOME });
    editTransactionByUser(service, { id: expense, transactionType: TransactionType.EXPENSE });
    link(service, addPayment(service, 25), expense);

    const restorable = historyOf(service, expense).flatMap((entry) =>
      entry.fields.filter((field) => field.restorable).map((field) => field.field)
    );

    expect(restorable).toEqual([]);
    expect(() => restoreValue(service, expense, { field: "mark", from: "", to: "", restorable: true })).toThrow(REFUSAL);
  });
});

describe("deleting a side of a reimbursement", () => {
  const nothingRemainsOf = (service: PlenifyService, id: string) => {
    expect(service.store.hasRow(Tables.transactions, id)).toBe(false);
    for (const table of [Tables.parts, Tables.changes]) {
      expect(Object.values(service.store.getTable(table)).filter((row) => row.transaction === id)).toEqual([]);
    }
    expect(
      Object.values(service.store.getTable(Tables.links)).filter(
        (row) => row.fromTransaction === id || row.toTransaction === id
      )
    ).toEqual([]);
  };

  it.each<[string, (service: PlenifyService, id: string) => void]>([
    ["from its page", (service, id) => service.deleteTransaction(id)],
    ["in bulk", (service, id) => deleteTransactions(service, [id])],
    [
      "with those of an old account",
      (service, id) => {
        service.store.delCell(Tables.transactions, id, "accountId");
        deleteLegacyAccountTransactions(service, "", { search: service.getTransaction(id)!.description });
      },
    ],
  ])("first undoes it, %s", (_, remove) => {
    for (const deleted of ["payment", "expense"]) {
      const { service, dinner, payments } = dinnerWithThreePayments();
      link(service, payments[0], dinner);
      link(service, payments[1], dinner);
      const gone = deleted === "payment" ? payments[0] : dinner;
      if (deleted === "expense") editTransactionByUser(service, { id: dinner, description: "Invented party" });

      remove(service, gone);

      nothingRemainsOf(service, gone);
      if (deleted === "payment") {
        expect(partsShown(service, dinner)).toEqual(["75", "-25"]);
        expect(marchTotals(service).expense).toBe(75);
      } else {
        for (const payment of payments) expect(service.getTransaction(payment)?.mark).toBeUndefined();
        expect(aprilTotals(service).income).toBe(75);
        expect(changesOf(service, payments[0]).map((change) => change.action)).toEqual(["reimburse", "undoReimbursement"]);
      }
    }
  });

  it("removes both sides deleted together", () => {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);

    deleteTransactions(service, [dinner, payments[0]]);

    nothingRemainsOf(service, dinner);
    nothingRemainsOf(service, payments[0]);
  });

  it("makes a payment split over two parts of the deleted expense count whole again", () => {
    const service = makeService();
    const expense = add(service);
    editTransactionByUser(service, {
      id: expense,
      split: [
        { id: "a", amount: 60, categories: ["c_food"], excluded: false },
        { id: "b", amount: 40, categories: ["c_home"], excluded: false },
      ],
    });
    const payment = addPayment(service, 120);
    reimburse(service, whole(payment), { transaction: expense, part: "a" });
    reimburse(service, firstPartOf(service, payment), { transaction: expense, part: "b" });
    expect(aprilTotals(service).income).toBe(20);

    service.deleteTransaction(expense);

    expect(stateOf(service, payment)).toEqual({ mark: undefined, split: undefined, tags: ["c_food"], amount: 120 });
  });
});

describe("other writes and reimbursements", () => {
  function repaid() {
    const { service, dinner, payments } = dinnerWithThreePayments();
    link(service, payments[0], dinner);
    return { service, dinner, payment: payments[0] };
  }

  const stands = (service: PlenifyService, dinner: string, payment: string) => {
    expect(reimbursementsOf(service, payment)[0]?.otherId).toBe(dinner);
    expect(marchTotals(service).expense).toBe(75);
  };

  it("keeps them when an Account is merged into another", () => {
    const { service, dinner, payment } = repaid();
    service.store.setRow(Tables.accounts, "other", { name: "Other account", kind: "Current", currency: "EUR" });

    mergeAccounts(service, "main", "other");

    stands(service, dinner, payment);
  });

  it("keeps them through a Backup", async () => {
    const { service, dinner, payment } = repaid();
    const restored = makeService();

    await restored.importDb(service.exportDb());

    stands(restored, dinner, payment);
    undo(restored, payment);
    expect(partsShown(restored, dinner)).toBeUndefined();
  });

  it("undoes one whose side moves to an Account in another currency", () => {
    const { service, dinner, payment } = repaid();
    service.store.setRow(Tables.accounts, "usd", { name: "Dollar account", kind: "Current", currency: "USD" });

    moveTransactionsToAccount(service, [payment], "usd");

    expect(reimbursementsOf(service, dinner)).toEqual([]);
    expect(partsShown(service, dinner)).toBeUndefined();
    expect(service.getTransaction(payment)?.mark).toBeUndefined();
  });

  it("ignores a link to a Transaction that isn't there, as a Backup merge could leave", () => {
    const { service, dinner, payment } = repaid();
    service.store.delRow(Tables.transactions, payment);

    expect(reimbursementsOf(service, dinner)).toEqual([]);
  });
});

describe("a Match and a reimbursement", () => {
  function waitingPayment(chosen: Partial<Transaction> = {}) {
    const service = makeService();
    const dinner = add(service);
    const typed = addPayment(service, 25, { tags: ["c_home"], ...chosen });
    fromBeforeSources(service, typed);
    const waiting = addPayment(service, 25, { description: "INVENTED TRANSFER IN", tags: [] });
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, {
      kind: SourceRecordKind.BANK,
      source: "bank-main",
      amount: 25,
      bookingDate: "2026-04-02",
      currency: "EUR",
    });
    return { service, dinner, typed, waiting, recordId };
  }

  const join = (service: PlenifyService, recordId: string, typed: string, waiting: string) =>
    joinRecord(service, recordId, typed, { automatic: false, candidates: [typed], absorbing: waiting });

  it("moves the link to the one that stays, and gives it back on undo", () => {
    const { service, dinner, typed, waiting, recordId } = waitingPayment();
    link(service, waiting, dinner);
    const before = stateOf(service, waiting);

    join(service, recordId, typed, waiting);

    expect(reimbursementsOf(service, dinner)[0].otherId).toBe(typed);
    expect(service.getTransaction(typed)?.mark).toBe(TransactionMark.EXCLUDED);
    expect(allTotals(service)).toEqual({ income: 0, expense: 75 });

    undoMatchOfRecord(service, recordId);

    expect(reimbursementsOf(service, dinner)[0].otherId).toBe(waiting);
    expect(stateOf(service, waiting)).toEqual(before);
    expect(service.getTransaction(typed)?.mark).toBeUndefined();
    expect(allTotals(service)).toEqual({ income: 25, expense: 75 });
  });

  it("moves the Split of a linked expense to the one that stays, with its Categories", () => {
    const service = makeService();
    const chosen = add(service, { tags: ["c_home"] });
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payment = addPayment(service, 25);
    link(service, payment, waiting);
    const before = stateOf(service, waiting);

    join(service, recordId, chosen, waiting);

    expect(partsShown(service, chosen)).toEqual(["75", "-25"]);
    expect(service.getTransaction(chosen)!.split!.map((part) => part.categories)).toEqual([["c_home"], ["c_home"]]);
    expect([...lockedPartsOf(service, chosen)]).toHaveLength(1);
    expect(marchTotals(service).expense).toBe(75);

    undoMatchOfRecord(service, recordId);

    expect(partsShown(service, chosen)).toBeUndefined();
    expect(service.getTransaction(chosen)?.tags).toEqual(["c_home"]);
    expect(stateOf(service, waiting)).toEqual(before);
    expect(reimbursementsOf(service, payment)[0].otherId).toBe(waiting);
  });

  it.each<[string, (service: PlenifyService, typed: string, dinner: string) => void]>([
    [
      "its own Split",
      (service, typed) =>
        editTransactionByUser(service, {
          id: typed,
          split: [1, 2].map((n) => ({ id: `own${n}`, amount: 12.5, categories: [], excluded: false })),
        }),
    ],
    [
      "its own mark",
      (service, typed) => editTransactionByUser(service, { id: typed, mark: TransactionMark.TRANSFER }),
    ],
    [
      "a mark the user removed",
      (service, typed) => {
        editTransactionByUser(service, { id: typed, mark: TransactionMark.EXCLUDED });
        editTransactionByUser(service, { id: typed, mark: "" });
      },
    ],
    [
      "its own reimbursement",
      (service, typed) => {
        const other = add(service, { description: "Invented cinema", amount: 25 });
        link(service, typed, other);
      },
    ],
  ])("keeps the one that stays as it is with %s, and gives everything back on undo", (_, prepare) => {
    const { service, dinner, typed, waiting, recordId } = waitingPayment();
    prepare(service, typed, dinner);
    link(service, waiting, dinner);
    const chosen = stateOf(service, typed);
    const before = [dinner, waiting].map((id) => stateOf(service, id));
    const links = reimbursementsOf(service, typed).length;

    join(service, recordId, typed, waiting);

    expect(stateOf(service, typed)).toEqual(chosen);
    expect(reimbursementsOf(service, typed)).toHaveLength(links);
    expect(reimbursementsOf(service, dinner)).toEqual([]);
    expect(partsShown(service, dinner)).toBeUndefined();

    undoMatchOfRecord(service, recordId);

    expect(stateOf(service, typed)).toEqual(chosen);
    expect([dinner, waiting].map((id) => stateOf(service, id))).toEqual(before);
    expect(reimbursementsOf(service, dinner)[0].otherId).toBe(waiting);
  });

  function joinedExpenseWithAPartExcludedOnPaying() {
    const service = makeService();
    const chosen = add(service, { tags: ["c_home"] });
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    editTransactionByUser(service, {
      id: waiting,
      split: [
        { id: "mine", amount: 70, categories: ["c_food"], excluded: false },
        { id: "theirs", amount: 30, categories: ["c_food"], excluded: true },
      ],
    });
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payment = addPayment(service, 30);
    reimburse(service, whole(payment), { transaction: waiting, part: "theirs" });
    const before = stateOf(service, chosen);
    join(service, recordId, chosen, waiting);
    return { service, chosen, waiting, recordId, payment, before };
  }

  it("leaves nothing of a Split with a part excluded on paying on the one that stayed", () => {
    const { service, chosen, waiting, recordId, before } = joinedExpenseWithAPartExcludedOnPaying();
    expect(partsShown(service, chosen)).toEqual(["70", "-30"]);

    undoMatchOfRecord(service, recordId);

    expect(stateOf(service, chosen)).toEqual(before);
    expect(partsShown(service, waiting)).toEqual(["70", "-30"]);
  });

  it.each([
    ["the reimbursement was undone", true],
    ["a part was recategorized", false],
  ])("counts the one that stayed whole again when %s after the join", (_, undone) => {
    const { service, chosen, recordId, payment } = joinedExpenseWithAPartExcludedOnPaying();
    if (undone) undo(service, payment);
    else {
      const [rest, held] = service.getTransaction(chosen)!.split!;
      editTransactionByUser(service, { id: chosen, split: [{ ...rest, categories: ["c_food"] }, held] });
    }

    undoMatchOfRecord(service, recordId);

    expect(totals(service, march(1), march(31)).expense).toBe(170);
  });

  it("gives a reimbursement made after the join the part that only the moved Split excluded", () => {
    const service = makeService();
    const chosen = add(service);
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    editTransactionByUser(service, {
      id: waiting,
      split: [
        { id: "shared", amount: 10, categories: ["c_food"], excluded: true },
        { id: "mine", amount: 90, categories: ["c_food"], excluded: false },
      ],
    });
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    reimburse(service, whole(addPayment(service, 90)), { transaction: waiting, part: "mine" });
    join(service, recordId, chosen, waiting);
    const late = addPayment(service, 10);
    const shared = service.getTransaction(chosen)!.split![0]!;
    reimburse(service, whole(late), { transaction: chosen, part: shared.id });

    undoMatchOfRecord(service, recordId);
    expect(partsShown(service, chosen)!.sort()).toEqual(["-10", "90"]);

    undo(service, late);
    expect(service.getTransaction(chosen)!.split).toBeUndefined();
    expect(service.getTransaction(chosen)!.mark).toBeFalsy();
  });

  it("counts the one that stayed again when the moved parts were redrawn before the Match was undone", () => {
    const service = makeService();
    const chosen = add(service);
    fromBeforeSources(service, chosen);
    const waiting = add(service, { mark: TransactionMark.EXCLUDED });
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payment = addPayment(service, 30);
    reimburse(service, whole(payment), whole(waiting));
    join(service, recordId, chosen, waiting);
    undo(service, payment);
    reimburse(service, whole(payment), whole(chosen));

    undoMatchOfRecord(service, recordId);
    undo(service, payment);

    expect(service.getTransaction(chosen)!.split).toBeUndefined();
    expect(service.getTransaction(chosen)!.mark).toBeFalsy();
  });

  function joinedRepaidExpense(split?: { id: string; amount: number; categories: string[]; excluded: boolean }[], paid = 100) {
    const service = makeService();
    const chosen = add(service);
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    if (split) editTransactionByUser(service, { id: waiting, split });
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payment = addPayment(service, paid);
    reimburse(service, whole(payment), { transaction: waiting, part: split ? split[1]!.id : "" });
    const original = service.getTransaction(chosen)!.tags;
    join(service, recordId, chosen, waiting);
    return { service, chosen, recordId, payment, original };
  }

  it("keeps the mark set by hand after the join and the undo of the moved reimbursement", () => {
    const { service, chosen, recordId, payment } = joinedRepaidExpense();
    undo(service, payment);
    editTransactionByUser(service, { id: chosen, mark: TransactionMark.EXCLUDED });

    undoMatchOfRecord(service, recordId);

    expect(service.getTransaction(chosen)!.mark).toBe(TransactionMark.EXCLUDED);
  });

  it("keeps the Split made by hand after the join and the undo of the moved reimbursement", () => {
    const { service, chosen, recordId, payment } = joinedRepaidExpense();
    undo(service, payment);
    editTransactionByUser(service, {
      id: chosen,
      split: [
        { id: "kept", amount: 60, categories: ["c_food"], excluded: false },
        { id: "mine", amount: 40, categories: ["c_food"], excluded: true },
      ],
    });

    detachRecord(service, recordId);

    expect(partsShown(service, chosen)).toEqual(["60", "-40"]);
  });

  it("gives the one that stayed its own Categories back after a later reimbursement of a moved part", () => {
    const { service, chosen, recordId, original } = joinedRepaidExpense(
      [
        { id: "food", amount: 50, categories: ["c_food"], excluded: false },
        { id: "home", amount: 50, categories: ["c_home"], excluded: false },
      ],
      20
    );
    const later = addPayment(service, 10);
    const counted = service.getTransaction(chosen)!.split!.find((part) => !part.excluded && part.amount === 30)!;
    reimburse(service, whole(later), { transaction: chosen, part: counted.id });

    undoMatchOfRecord(service, recordId);

    expect(partsShown(service, chosen)!.sort()).toEqual(["-10", "90"]);
    expect(service.getTransaction(chosen)!.split!.map((part) => part.categories)).toEqual([original, original]);

    undo(service, later);
    expect(service.getTransaction(chosen)!.split).toBeUndefined();
    expect(service.getTransaction(chosen)!.tags).toEqual(original);
  });

  it("keeps a part excluded by hand after the join while the moved reimbursement stands", () => {
    const { service, chosen, recordId } = joinedRepaidExpense(
      [
        { id: "food", amount: 50, categories: ["c_food"], excluded: false },
        { id: "home", amount: 50, categories: ["c_home"], excluded: false },
      ],
      20
    );
    const [food, ...others] = service.getTransaction(chosen)!.split!.sort((a, b) => b.amount - a.amount);
    editTransactionByUser(service, { id: chosen, split: [{ ...food!, excluded: true }, ...others] });

    undoMatchOfRecord(service, recordId);

    expect(partsShown(service, chosen)!.sort()).toEqual(["-50", "50"]);
  });

  it("keeps a reimbursement made of the whole one that stayed after the join", () => {
    const service = makeService();
    const chosen = add(service);
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payment = addPayment(service, 100);
    reimburse(service, whole(payment), whole(waiting));
    join(service, recordId, chosen, waiting);
    undo(service, payment);
    reimburse(service, whole(addPayment(service, 100)), whole(chosen));

    undoMatchOfRecord(service, recordId);

    expect(service.getTransaction(chosen)!.mark).toBe(TransactionMark.EXCLUDED);
    expect(reimbursementsOf(service, chosen)).toHaveLength(1);
  });

  it("does not return a dropped reimbursement to an Excluded expense another one has taken since", () => {
    const service = makeService();
    const expense = add(service, { amount: 30, mark: TransactionMark.EXCLUDED });
    const chosen = addPayment(service, 30);
    fromBeforeSources(service, chosen);
    editTransactionByUser(service, { id: chosen, mark: TransactionMark.EXCLUDED });
    editTransactionByUser(service, { id: chosen, mark: "" });
    const waiting = addPayment(service, 30);
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    reimburse(service, whole(waiting), whole(expense));
    join(service, recordId, chosen, waiting);
    const late = addPayment(service, 30);
    reimburse(service, whole(late), whole(expense));

    undoMatchOfRecord(service, recordId);

    expect(reimbursementsOf(service, expense).map((link) => link.otherId)).toEqual([late]);
  });

  it("keeps a Transfer made after the join and the undo of the moved reimbursement", () => {
    const { service, chosen, recordId, payment } = joinedRepaidExpense();
    undo(service, payment);
    service.store.setRow(Tables.accounts, "card", { name: "Card", kind: "Card", currency: "EUR" });
    const other = addPayment(service, 100, { accountId: "card" });
    expect(linkTransfer(service, chosen, other)).toBe(true);

    undoMatchOfRecord(service, recordId);

    expect(service.getTransaction(chosen)!.mark).toBe(TransactionMark.TRANSFER);
    expect(otherSideOf(service, chosen)).toBe(other);
  });

  it("keeps a one that stays Excluded so after its link is undone", () => {
    const { service, dinner, typed, waiting, recordId } = waitingPayment({ mark: TransactionMark.EXCLUDED });
    link(service, waiting, dinner);
    join(service, recordId, typed, waiting);
    expect(reimbursementsOf(service, dinner)[0].otherId).toBe(typed);

    undo(service, typed);

    expect(service.getTransaction(typed)?.mark).toBe(TransactionMark.EXCLUDED);
    expect(partsShown(service, dinner)).toBeUndefined();
  });

  it("does not bring back a reimbursement undone after the join", () => {
    const { service, dinner, typed, waiting, recordId } = waitingPayment();
    const second = addPayment(service, 25);
    link(service, waiting, dinner);
    link(service, second, dinner);
    join(service, recordId, typed, waiting);
    undo(service, typed);

    undoMatchOfRecord(service, recordId);

    expect(service.getTransaction(waiting)?.mark).toBeUndefined();
    expect(reimbursementsOf(service, waiting)).toEqual([]);
    expect(partsShown(service, dinner)).toEqual(["75", "-25"]);
  });

  it("does not bring back one of several parts undone after the join", () => {
    const service = makeService();
    const chosen = add(service);
    fromBeforeSources(service, chosen);
    const waiting = add(service);
    const recordId = Object.entries(service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === waiting
    )![0];
    service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
    const payments = [25, 25].map((amount) => addPayment(service, amount));
    payments.forEach((payment) => link(service, payment, waiting));
    join(service, recordId, chosen, waiting);
    undo(service, payments[0]);

    undoMatchOfRecord(service, recordId);

    expect(partsShown(service, waiting)).toEqual(["75", "-25"]);
    expect(partsShown(service, chosen)).toBeUndefined();
    expect(reimbursementsOf(service, payments[1])[0].otherId).toBe(waiting);
    expect(service.getTransaction(payments[0])?.mark).toBeUndefined();
  });

  it("removes everything when the one that stayed is deleted", () => {
    const { service, dinner, typed, waiting, recordId } = waitingPayment();
    link(service, waiting, dinner);
    join(service, recordId, typed, waiting);

    service.deleteTransaction(typed);

    expect(partsShown(service, dinner)).toBeUndefined();
    expect(service.store.getRowCount(Tables.links)).toBe(0);
  });
});

const connection = {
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
      kind: "Current" as const,
    },
  ],
};

const bankAnswer: BankSyncResponse = {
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

describe("records joining a reimbursed Transaction", () => {
  function repaidFromBeforeSources() {
    const { service, dinner, payments } = dinnerWithThreePayments();
    service.store.setCell(Tables.sourceRecords, `manual:${dinner}`, "kind", SourceRecordKind.LEGACY);
    link(service, payments[0], dinner);
    return { service, dinner, payment: payments[0], parts: service.getTransaction(dinner)!.split };
  }

  const stands = ({ service, dinner, payment, parts }: ReturnType<typeof repaidFromBeforeSources>) => {
    expect(service.getTransaction(dinner)!.split).toEqual(parts);
    expect(reimbursementsOf(service, payment)[0].otherId).toBe(dinner);
  };

  it("keeps it when a Sync joins it, also when the record arrives again, and when it is detached", () => {
    const repaid = repaidFromBeforeSources();
    applyAccountChoices(repaid.service, connection, [{ bankAccountId: "acc-1", action: "addTo", accountId: "main" }]);

    expect(applySync(repaid.service, bankAnswer)).toMatchObject({ joined: 1, created: 0 });
    applySync(repaid.service, bankAnswer);

    stands(repaid);
    const [recordId] = Object.entries(repaid.service.store.getTable(Tables.sourceRecords)).find(
      ([, record]) => record.transaction === repaid.dinner && record.kind === SourceRecordKind.BANK
    )!;
    detachRecord(repaid.service, recordId);
    stands(repaid);
  });

  it("keeps it when an upload joins it and when the row is released", () => {
    const repaid = repaidFromBeforeSources();
    const { service, dinner } = repaid;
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
    stands(repaid);

    releaseJoinedRecord(service, recordId);
    stands(repaid);
  });

  it("follows the one that stays when an earlier bank record absorbs it, and returns on undo", () => {
    const service = makeService();
    service.store.setRow(Tables.sources, "bank-main", { sourceKind: "bank", account: "main" });
    const legacy = add(service);
    service.store.delRow(Tables.sourceRecords, `manual:${legacy}`);
    service.store.setRow(Tables.sourceRecords, `legacy:${legacy}`, { kind: SourceRecordKind.LEGACY, transaction: legacy });
    const bank = add(service, { description: "CARD PAYMENT DINNER", tags: [] });
    service.store.delRow(Tables.sourceRecords, `manual:${bank}`);
    service.store.setRow(Tables.sourceRecords, "r-bank", {
      kind: SourceRecordKind.BANK,
      source: "bank-main",
      bookingDate: "2026-03-10",
      amount: -100,
      currency: "EUR",
      description: "CARD PAYMENT DINNER",
      transaction: bank,
      dismissed: false,
    });
    const payment = addPayment(service, 25);
    link(service, payment, legacy);

    expect(matchEarlierBankRecords(service)).toBe(1);

    expect(partsShown(service, bank)).toEqual(["75", "-25"]);
    expect(reimbursementsOf(service, payment)[0].otherId).toBe(bank);
    expect(marchTotals(service).expense).toBe(75);

    expect(undoMatch(service, bank)).toBe(legacy);

    expect(partsShown(service, bank)).toBeUndefined();
    expect(partsShown(service, legacy)).toEqual(["75", "-25"]);
    expect(reimbursementsOf(service, payment)[0].otherId).toBe(legacy);
  });

  it("moves the link when the waiting one is joined from Matches to review", () => {
    const service = makeService();
    const typed = add(service);
    service.store.setCell(Tables.sourceRecords, `manual:${typed}`, "kind", SourceRecordKind.LEGACY);
    applyAccountChoices(service, connection, [{ bankAccountId: "acc-1", action: "addTo", accountId: "main" }]);
    add(service, { description: "Another dinner" });
    applySync(service, bankAnswer);
    const [waiting] = matchesToReview(service);
    const payment = addPayment(service, 25);
    markPossibleMatch(service, waiting);
    link(service, payment, waiting);

    expect(joinCandidate(service, waiting, typed)).toBe(true);

    expect(partsShown(service, typed)).toEqual(["75", "-25"]);
    expect(reimbursementsOf(service, payment)[0].otherId).toBe(typed);
  });
});
