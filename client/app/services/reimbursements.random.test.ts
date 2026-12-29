/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction } from "./sourceRecords";
import {
  expensesToReimburse,
  reimbursablePartsOf,
  reimburse,
  reimbursementsOf,
  undoReimbursement,
} from "./reimbursements";
import { editTransactionByUser } from "./userEdits";
import { joinRecord, undoMatchOfRecord } from "./matcher";
import { cents, countedTransactions, TransactionMark, TransactionType } from "../models/transaction";
import { SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({ getStore: () => store, save: async () => undefined }),
}));

const SEEDS = 120;
const STEPS = 12;
const CATEGORIES = ["a", "b"];

function randomFrom(seed: number) {
  let state = seed + 1;
  const next = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const below = (limit: number) => Math.floor(next() * limit);
  const oneOf = <T>(items: T[]) => items[below(items.length)]!;
  return { next, below, oneOf };
}

type Random = ReturnType<typeof randomFrom>;

function emptyService() {
  const service = new PlenifyService();
  service.defaultCategoryId = "d";
  service.store.setTable(Tables.categories, {
    d: { name: "d", color: "#1" },
    a: { name: "a", color: "#2" },
    b: { name: "b", color: "#3" },
  });
  service.store.setRow(Tables.accounts, "main", { name: "Main account", kind: "Current", currency: "EUR" });
  return service;
}

const add = (service: PlenifyService, random: Random, transactionType: TransactionType, amount: number) =>
  addManualTransaction(service, {
    accountId: "main",
    date: new Date(2026, 2, 1 + random.below(20)),
    description: "Invented",
    amount,
    transactionType,
    tags: [random.oneOf(CATEGORIES)],
  });

function addMarkedOrSplit(service: PlenifyService, random: Random, type: TransactionType, amount: number) {
  const id = add(service, random, type, amount);
  const roll = random.next();
  if (roll > 0.8) editTransactionByUser(service, { id, mark: TransactionMark.EXCLUDED });
  else if (roll < 0.4) {
    const first = 1 + random.below(amount - 2);
    const part = (name: string, size: number, category: string) => ({
      id: `${id}-${name}`,
      amount: size,
      categories: [category],
      excluded: random.next() < 0.25,
    });
    editTransactionByUser(service, { id, split: [part("1", first, "a"), part("2", amount - first, "b")] });
  }
  return id;
}

const countedByCategory = (service: PlenifyService, id: string) =>
  countedTransactions([service.getTransaction(id)!])
    .map((counted) => `${counted.tags[0]} ${cents(counted.amount)}`)
    .sort()
    .reduce<Record<string, number>>((totals, line) => {
      const [category, amount] = line.split(" ") as [string, string];
      return { ...totals, [category]: (totals[category] ?? 0) + Number(amount) };
    }, {});

function faultsOf(service: PlenifyService) {
  const faults: string[] = [];
  const held = new Set<string>();
  for (const link of Object.values(service.store.getTable(Tables.links))) {
    const [from, to] = (["from", "to"] as const).map((end) => {
      const id = String(link[`${end}Transaction`]);
      const part = String(link[`${end}Part`] ?? "");
      const transaction = service.getTransaction(id);
      if (held.has(`${id} ${part}`)) faults.push("a part is held twice");
      held.add(`${id} ${part}`);
      const found = transaction?.split?.find((each) => each.id === part);
      const excluded = part
        ? found?.excluded === true
        : transaction?.mark === TransactionMark.EXCLUDED && !transaction.split;
      if (!excluded) faults.push("a held part counts or is gone");
      return cents((part ? found?.amount : transaction?.amount) ?? 0);
    });
    if (from !== to) faults.push("the sides of a link differ");
  }
  for (const id of service.store.getRowIds(Tables.transactions)) {
    const transaction = service.getTransaction(id)!;
    const linked = reimbursementsOf(service, id).reduce((sum, link) => sum + cents(link.amount), 0);
    const counted = countedTransactions([transaction]).reduce((sum, each) => sum + cents(each.amount), 0);
    if (counted + linked > cents(transaction.amount)) faults.push("a linked amount still counts");
    const parts = transaction.split;
    if (parts && parts.reduce((sum, part) => sum + cents(part.amount), 0) !== cents(transaction.amount)) {
      faults.push("the parts don't add up");
    }
  }
  return faults;
}

function reimburseAtRandom(service: PlenifyService, random: Random) {
  const payments = service.store
    .getRowIds(Tables.transactions)
    .flatMap((id) => reimbursablePartsOf(service, id).map(({ part }) => ({ transaction: id, part })));
  if (!payments.length) return;
  const payment = random.oneOf(payments);
  const expenses = expensesToReimburse(service, payment).flatMap(({ transaction, choices }) =>
    choices.map(({ part }) => ({ transaction: transaction.id!, part }))
  );
  if (expenses.length) reimburse(service, payment, random.oneOf(expenses));
}

function undoAtRandom(service: PlenifyService, random: Random) {
  const links = service.store.getRowIds(Tables.links);
  if (links.length) undoReimbursement(service, random.oneOf(links));
}

function matchInWaiting(service: PlenifyService, random: Random, ids: string[]) {
  const waiting = random.oneOf(ids);
  const { transactionType, amount } = service.getTransaction(waiting)!;
  const chosen = add(service, random, transactionType, amount);
  service.store.setCell(Tables.sourceRecords, `manual:${chosen}`, "kind", SourceRecordKind.LEGACY);
  const recordId = `manual:${waiting}`;
  service.store.setPartialRow(Tables.sourceRecords, recordId, { kind: SourceRecordKind.BANK, source: "bank-main" });
  return {
    chosen,
    join: () =>
      joinRecord(service, recordId, chosen, { automatic: false, candidates: [chosen], absorbing: waiting }),
    undo: () => undoMatchOfRecord(service, recordId),
  };
}

function faultsAfterASequence(seed: number) {
  const random = randomFrom(seed);
  const service = emptyService();
  const ids = [
    ...[0, 1].map(() => addMarkedOrSplit(service, random, TransactionType.EXPENSE, 10 + random.below(90))),
    ...[0, 1, 2, 3].map(() => addMarkedOrSplit(service, random, TransactionType.INCOME, 5 + random.below(40))),
  ];
  const match = matchInWaiting(service, random, ids);
  const everyId = [...ids, match.chosen];
  const original = new Map(everyId.map((id) => [id, countedByCategory(service, id)]));
  const faults: string[] = [];
  let matched: "not yet" | "joined" | "undone" = "not yet";
  for (let step = 0; step < STEPS; step++) {
    const roll = random.next();
    if (roll < 0.12 && matched === "not yet") {
      match.join();
      matched = "joined";
    } else if (roll < 0.2 && matched === "joined") {
      match.undo();
      matched = "undone";
    } else if (roll < 0.75) reimburseAtRandom(service, random);
    else undoAtRandom(service, random);
    faults.push(...faultsOf(service));
  }
  if (matched === "joined") match.undo();
  faults.push(...faultsOf(service));
  while (service.store.getRowCount(Tables.links)) undoAtRandom(service, random);
  for (const id of everyId) {
    const now = countedByCategory(service, id);
    if (JSON.stringify(now) !== JSON.stringify(original.get(id))) faults.push("a total or Category changed");
  }
  return [...new Set(faults)];
}

describe("random sequences of reimbursements, their undo, a Match and its undo", () => {
  it("keep the links sound and give every total and Category back", () => {
    const failed = Array.from({ length: SEEDS }, (_, seed) => ({ seed, faults: faultsAfterASequence(seed) })).filter(
      ({ faults }) => faults.length
    );

    expect(failed).toEqual([]);
  }, 60000);
});
