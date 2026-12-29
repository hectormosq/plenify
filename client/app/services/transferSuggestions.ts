import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { canBeTheOtherSide } from "./linkedTransactions";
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

const areAPair = (service: PlenifyService, one: Transaction, other: Transaction) =>
  daysApart(one, other) <= DAYS_APART && canBeTheOtherSide(service, one, other);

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
  return closestFirst(
    transaction,
    sameMoney.filter((other) => areAPair(service, transaction, other))
  );
}

export function transferSuggestions(service: PlenifyService): string[] {
  const pairable = transactionsThatCanPair(service);
  const sameMoney = byMoney(pairable);
  return pairable
    .filter((transaction) => transaction.transactionType === TransactionType.EXPENSE)
    .filter((transaction) => sameMoney.get(moneyOf(transaction))!.some((other) => areAPair(service, transaction, other)))
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map((transaction) => transaction.id!);
}
