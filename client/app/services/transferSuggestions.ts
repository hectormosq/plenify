import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { asOneAction, withAbsorbed, writeChange } from "./changeHistory";
import { canBeTheOtherSide, linkTransfer } from "./linkedTransactions";
import { descriptionSimilarity } from "./matcher";
import { daysBetween, isoDate } from "./sourceRecords";
import { cents, isValidDate, Transaction, TransactionMark, TransactionType } from "../models/transaction";

const DAYS_APART = 4;

const daysApart = (one: Transaction, other: Transaction) => daysBetween(isoDate(one.date), isoDate(other.date));

const canBeAPairByItself = ({ date, mark, split }: Transaction) =>
  isValidDate(date) && mark !== TransactionMark.EXCLUDED && !split;

function transactionsThatCanPair(service: PlenifyService) {
  return service
    .getTransactionByProps({} as Transaction)
    .ALL.filter(
      (transaction) =>
        canBeAPairByItself(transaction) &&
        service.store.getCell(Tables.transactions, transaction.id!, "sample") !== true
    );
}

const moneyOf = ({ amount, currency }: Transaction) => `${currency} ${cents(amount)}`;

function byMoney(transactions: Transaction[]) {
  const found = new Map<string, Transaction[]>();
  for (const transaction of transactions) {
    const key = moneyOf(transaction);
    found.set(key, [...(found.get(key) ?? []), transaction]);
  }
  return found;
}

const pairId = (one: string, other: string) => [one, other].sort().join("|");

function rejectionsOf(service: PlenifyService) {
  const pairs = Object.values(service.store.getTable(Tables.rejectedTransfers));
  if (!pairs.length) return () => false;
  const ids = service.store.getRowIds(Tables.transactions);
  const joined = new Map(ids.map((id) => [id, [...withAbsorbed(service, [id])]]));
  const rejected = new Set(pairs.map(({ one, other }) => pairId(String(one), String(other))));
  return (one: string, other: string) =>
    joined.get(one)!.some((each) => joined.get(other)!.some((another) => rejected.has(pairId(each, another))));
}

type Rejected = ReturnType<typeof rejectionsOf>;

const areAPair = (service: PlenifyService, rejected: Rejected, one: Transaction, other: Transaction) =>
  daysApart(one, other) <= DAYS_APART && canBeTheOtherSide(service, one, other) && !rejected(one.id!, other.id!);

function closestFirst(transaction: Transaction, candidates: Transaction[]) {
  const likeness = (other: Transaction) => descriptionSimilarity(transaction.description, other.description);
  return candidates.sort(
    (a, b) => likeness(b) - likeness(a) || daysApart(transaction, a) - daysApart(transaction, b)
  );
}

export function transferCandidates(service: PlenifyService, transactionId: string): Transaction[] {
  const pairable = transactionsThatCanPair(service);
  const transaction = pairable.find((each) => each.id === transactionId);
  if (!transaction) return [];
  const sameMoney = byMoney(pairable).get(moneyOf(transaction)) ?? [];
  const rejected = rejectionsOf(service);
  return closestFirst(
    transaction,
    sameMoney.filter((other) => areAPair(service, rejected, transaction, other))
  );
}

export function transferSuggestions(service: PlenifyService): string[] {
  const pairable = transactionsThatCanPair(service);
  const sameMoney = byMoney(pairable);
  const rejected = rejectionsOf(service);
  return pairable
    .filter((transaction) => transaction.transactionType === TransactionType.EXPENSE)
    .filter((transaction) => sameMoney.get(moneyOf(transaction))!.some((other) => areAPair(service, rejected, transaction, other)))
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((transaction) => transaction.id!);
}

const isSuggested = (service: PlenifyService, transactionId: string, otherId: string) =>
  transferCandidates(service, transactionId).some((candidate) => candidate.id === otherId);

export const acceptTransferSuggestion = (service: PlenifyService, transactionId: string, otherId: string, now = Date.now()) =>
  isSuggested(service, transactionId, otherId) && linkTransfer(service, transactionId, otherId, { now, asSuggested: true });

export function rejectTransferSuggestion(service: PlenifyService, transactionId: string, otherId: string, now = Date.now()) {
  if (!isSuggested(service, transactionId, otherId)) return false;
  service.store.transaction(() =>
    asOneAction(service, () => {
      service.store.setRow(Tables.rejectedTransfers, pairId(transactionId, otherId), {
        one: transactionId,
        other: otherId,
        ts: now,
      });
      writeChange(service, transactionId, "notATransfer", { automatic: false, chosen: otherId }, now);
      writeChange(service, otherId, "notATransfer", { automatic: false, chosen: transactionId }, now);
      service.updateLastUpdated();
    })
  );
  return true;
}

export function removeRejectedTransfersOf(service: PlenifyService, deletedIds: ReadonlySet<string>) {
  for (const [rowId, { one, other }] of Object.entries(service.store.getTable(Tables.rejectedTransfers))) {
    if (deletedIds.has(String(one)) || deletedIds.has(String(other))) service.store.delRow(Tables.rejectedTransfers, rowId);
  }
}
