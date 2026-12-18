import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { descriptionMatches, isTransactionType } from "../models/transaction";

export type AttentionProblem = "No valid date" | "No valid amount" | "No description" | "Unknown type";

export const ATTENTION_PROBLEMS: AttentionProblem[] = ["No valid date", "No valid amount", "No description", "Unknown type"];

export const TRANSACTION_CELLS = [
  "date",
  "account",
  "accountId",
  "sample",
  "description",
  "notes",
  "amount",
  "currency",
  "transactionType",
  "createdTs",
];

export interface StoredRecord {
  id: string;
  cells: Row;
}

export interface TransactionNeedingAttention {
  id: string;
  cells: Row;
  problems: AttentionProblem[];
  accountName: string;
  categories: string[];
  sourceRecords: StoredRecord[];
}

export interface AttentionFilter {
  account: string;
  problem: AttentionProblem | "";
  search: string;
}

export const NO_ATTENTION_FILTER: AttentionFilter = { account: "", problem: "", search: "" };

const isFiniteNumber = (value: unknown) => typeof value === "number" && Number.isFinite(value);

export const attentionProblemsOf = (cells: Row): AttentionProblem[] => [
  ...(isFiniteNumber(cells.date) ? [] : (["No valid date"] as const)),
  ...(isFiniteNumber(cells.amount) ? [] : (["No valid amount"] as const)),
  ...(String(cells.description ?? "").trim() ? [] : (["No description"] as const)),
  ...(isTransactionType(cells.transactionType) ? [] : (["Unknown type"] as const)),
];

const accountNameOf = (service: PlenifyService, cells: Row) => {
  if (cells.accountId) {
    const accountId = String(cells.accountId);
    return String(service.store.getCell(Tables.accounts, accountId, "name") ?? accountId);
  }
  const typedAccount = String(cells.account ?? "").trim();
  return typedAccount ? `${typedAccount} (not in an Account)` : "Not in an Account";
};

export function listTransactionsNeedingAttention(service: PlenifyService): TransactionNeedingAttention[] {
  const store = service.store;
  const categoryLinks = Object.values(store.getTable(Tables.transactionCategories));
  const sourceRecords = Object.entries(store.getTable(Tables.sourceRecords));

  return Object.entries(store.getTable(Tables.transactions))
    .map(([id, cells]) => ({ id, cells, problems: attentionProblemsOf(cells) }))
    .filter(({ cells, problems }) => cells.sample !== true && problems.length > 0)
    .map(({ id, cells, problems }) => ({
      id,
      cells,
      problems,
      accountName: accountNameOf(service, cells),
      categories: categoryLinks
        .filter((link) => link.transaction === id)
        .map((link) => String(store.getCell(Tables.categories, String(link.category), "name") ?? link.category)),
      sourceRecords: sourceRecords
        .filter(([, record]) => record.transaction === id)
        .map(([recordId, record]) => ({ id: recordId, cells: record })),
    }))
    .sort(
      (a, b) =>
        a.accountName.localeCompare(b.accountName) || Number(a.cells.createdTs ?? 0) - Number(b.cells.createdTs ?? 0)
    );
}

export const filterTransactionsNeedingAttention = (
  transactions: TransactionNeedingAttention[],
  { account, problem, search }: AttentionFilter
) =>
  transactions.filter(
    (transaction) =>
      (!account || transaction.accountName === account) &&
      (!problem || transaction.problems.includes(problem)) &&
      descriptionMatches(String(transaction.cells.description ?? ""), search)
  );

export function setTransactionsDate(service: PlenifyService, transactionIds: string[], date: Date) {
  if (Number.isNaN(date.getTime())) return 0;
  service.store.transaction(() => {
    for (const transactionId of transactionIds) {
      if (service.store.hasRow(Tables.transactions, transactionId)) {
        service.store.setCell(Tables.transactions, transactionId, "date", date.getTime());
      }
    }
    service.updateLastUpdated();
  });
  return transactionIds.length;
}

export function moveTransactionsToAccount(service: PlenifyService, transactionIds: string[], accountId: string) {
  if (!service.store.hasRow(Tables.accounts, accountId)) return 0;
  let moved = 0;
  service.store.transaction(() => {
    for (const transactionId of transactionIds) {
      if (service.moveTransactionToAccount(transactionId, accountId)) moved++;
    }
  });
  return moved;
}

export function deleteTransactions(service: PlenifyService, transactionIds: string[]) {
  service.store.transaction(() => {
    for (const transactionId of transactionIds) service.deleteTransaction(transactionId);
  });
  return transactionIds.length;
}

export const storedRecordHints = (cells: Row): string[] => [
  ...(cells.date === undefined ? ["No date was stored: the file's date couldn't be read when it was uploaded."] : []),
  ...(/Â|Ã/.test(String(cells.description ?? ""))
    ? ["The description has Â or Ã: the file was read as Latin-1 instead of UTF-8."]
    : []),
  ...(cells.transactionType !== undefined && !isTransactionType(cells.transactionType)
    ? [`The type "${String(cells.transactionType)}" is neither INCOME nor EXPENSE.`]
    : []),
];
