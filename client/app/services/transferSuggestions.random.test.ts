/**
 * @jest-environment node
 */
import PlenifyService, { Tables } from "./plenify";
import { addManualTransaction } from "./sourceRecords";
import { acceptTransferSuggestion, rejectTransferSuggestion, transferCandidates } from "./transferSuggestions";
import { linkTransfer, undoTransferAcceptance, unlinkTransfer } from "./linkedTransactions";
import { historyOf } from "./transactionHistory";
import { editTransactionByUser } from "./userEdits";
import { joinRecord, undoMatchOfRecord } from "./matcher";
import { TransactionMark, TransactionType } from "../models/transaction";
import { SourceRecordKind } from "../models/sources";

jest.mock("tinybase/persisters/persister-indexed-db", () => ({
  createIndexedDbPersister: (store: unknown) => ({ getStore: () => store, save: async () => undefined }),
}));

const SEEDS = 200;
const STEPS = 14;
const ACCOUNTS = ["main", "card"];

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
  service.store.setTable(Tables.categories, { d: { name: "d", color: "#1" } });
  for (const account of ACCOUNTS) {
    service.store.setRow(Tables.accounts, account, { name: account, kind: "Current", currency: "EUR" });
  }
  return service;
}

const add = (service: PlenifyService, random: Random, accountId: string, transactionType: TransactionType) =>
  addManualTransaction(service, {
    accountId,
    date: new Date(2026, 2, 1 + random.below(5)),
    description: random.oneOf(["Invented", "Invented payment", "Other"]),
    amount: 30,
    transactionType,
    tags: [],
    ...(random.next() < 0.2 ? { mark: TransactionMark.TRANSFER } : {}),
  });

const marksOf = (service: PlenifyService, ids: string[]) =>
  ids.map((id) => service.getTransaction(id)?.mark ?? "");

const idsOf = (service: PlenifyService) => service.store.getRowIds(Tables.transactions);

function faultsOf(service: PlenifyService, rejected: [string, string][]) {
  const faults: string[] = [];
  const linked = new Set<string>();
  for (const link of Object.values(service.store.getTable(Tables.links))) {
    const ends = [String(link.fromTransaction), String(link.toTransaction)];
    for (const id of ends) {
      if (linked.has(id)) faults.push("linked twice");
      linked.add(id);
      if (service.getTransaction(id)?.mark !== TransactionMark.TRANSFER) faults.push("a linked side counts or is gone");
    }
  }
  for (const [one, other] of rejected) {
    if (transferCandidates(service, one).some((candidate) => candidate.id === other)) faults.push("a rejected pair is back");
  }
  return faults;
}

function suggestedPairs(service: PlenifyService) {
  return idsOf(service).flatMap((id) =>
    transferCandidates(service, id).map((candidate) => [id, candidate.id!] as [string, string])
  );
}

const offeredToUndo = (service: PlenifyService) =>
  idsOf(service).flatMap((id) =>
    historyOf(service, id).flatMap((entry) => (entry.acceptedLinkId ? [entry.acceptedLinkId] : []))
  );

function undoEveryAcceptance(service: PlenifyService) {
  for (let offered = offeredToUndo(service); offered.length; offered = offeredToUndo(service)) {
    undoTransferAcceptance(service, offered[0]!);
  }
}

function matchInWaiting(service: PlenifyService, random: Random, ids: string[]) {
  const waiting = random.oneOf(ids);
  const { transactionType, accountId } = service.getTransaction(waiting)!;
  const chosen = add(service, random, accountId!, transactionType);
  service.store.setCell(Tables.sourceRecords, `manual:${chosen}`, "kind", SourceRecordKind.LEGACY);
  const recordId = `manual:${waiting}`;
  service.store.setPartialRow(Tables.sourceRecords, recordId, {
    kind: SourceRecordKind.BANK,
    source: `bank-${accountId}`,
  });
  return {
    chosen,
    join: () =>
      joinRecord(service, recordId, chosen, { automatic: false, candidates: [chosen], absorbing: waiting }),
    undo: () => undoMatchOfRecord(service, recordId),
  };
}

function editByHand(service: PlenifyService, random: Random) {
  const id = random.oneOf(idsOf(service));
  const roll = random.next();
  if (roll < 0.3) unlinkTransfer(service, id);
  else if (roll < 0.5) linkTransfer(service, id, random.oneOf(idsOf(service)));
  else editTransactionByUser(service, { id, mark: random.oneOf(["", TransactionMark.TRANSFER, TransactionMark.EXCLUDED]) });
}

function faultsAfterASequence(seed: number, byHand: boolean) {
  const random = randomFrom(seed);
  const service = emptyService();
  const ids = [TransactionType.EXPENSE, TransactionType.EXPENSE, TransactionType.INCOME, TransactionType.INCOME].map(
    (type) => add(service, random, type === TransactionType.EXPENSE ? "main" : "card", type)
  );
  const match = matchInWaiting(service, random, ids);
  const everyId = [...ids, match.chosen];
  const original = marksOf(service, everyId);
  const rejected: [string, string][] = [];
  const faults: string[] = [];
  let matched: "not yet" | "joined" | "undone" = "not yet";
  for (let step = 0; step < STEPS; step++) {
    const roll = random.next();
    const pairs = suggestedPairs(service);
    if (roll < 0.12 && matched === "not yet") {
      match.join();
      matched = "joined";
    } else if (roll < 0.22 && matched === "joined") {
      match.undo();
      matched = "undone";
    } else if (roll < 0.55 && pairs.length) {
      acceptTransferSuggestion(service, ...random.oneOf(pairs));
    } else if (roll < 0.65 && pairs.length) {
      const pair = random.oneOf(pairs);
      rejectTransferSuggestion(service, ...pair);
      rejected.push(pair);
    } else if (roll < 0.85 || !byHand) {
      const offered = offeredToUndo(service);
      if (offered.length) undoTransferAcceptance(service, random.oneOf(offered));
    } else editByHand(service, random);
    faults.push(...faultsOf(service, rejected));
  }
  if (random.next() < 0.5) undoEveryAcceptance(service);
  if (matched === "joined") match.undo();
  faults.push(...faultsOf(service, rejected));
  undoEveryAcceptance(service);
  const now = marksOf(service, everyId);
  if (!byHand && JSON.stringify(now) !== JSON.stringify(original)) {
    faults.push(`marks ${JSON.stringify(original)} ended as ${JSON.stringify(now)}`);
  }
  return [...new Set(faults)];
}

describe("random sequences of accepted and rejected Transfer suggestions, their undo, a Match and its undo", () => {
  const failedWith = (byHand: boolean) =>
    Array.from({ length: SEEDS }, (_, seed) => ({ seed, faults: faultsAfterASequence(seed, byHand) })).filter(
      ({ faults }) => faults.length
    );

  it("give every mark back", () => {
    expect(failedWith(false)).toEqual([]);
  }, 60000);

  it("keep the links sound and the rejected pairs away with hand edits in between", () => {
    expect(failedWith(true)).toEqual([]);
  }, 60000);
});
