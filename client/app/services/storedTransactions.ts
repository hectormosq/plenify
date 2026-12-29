import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { isTransactionType, isValidDate, SplitPart } from "../models/transaction";
import { partsByTransaction } from "./parts";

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

export interface StoredSourceRecord {
  id: string;
  cells: Row;
}

export interface StoredTransaction {
  id: string;
  cells: Row;
  problems: AttentionProblem[];
  accountName: string;
  categories: string[];
  parts: SplitPart[];
  sourceRecords: StoredSourceRecord[];
}

export const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export const isStoredDate = (value: unknown): value is number => isFiniteNumber(value) && isValidDate(new Date(value));

export const attentionProblemsOf = (cells: Row): AttentionProblem[] => [
  ...(isStoredDate(cells.date) ? [] : (["No valid date"] as const)),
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

export function storedTransactionsWhere(
  service: PlenifyService,
  keep: (stored: Pick<StoredTransaction, "id" | "cells" | "problems">) => boolean
): StoredTransaction[] {
  const store = service.store;
  const categoryLinks = Object.values(store.getTable(Tables.transactionCategories));
  const sourceRecords = Object.entries(store.getTable(Tables.sourceRecords));
  const parts = partsByTransaction(service);

  return Object.entries(store.getTable(Tables.transactions))
    .map(([id, cells]) => ({ id, cells, problems: attentionProblemsOf(cells) }))
    .filter(keep)
    .map(({ id, cells, problems }) => ({
      id,
      cells,
      problems,
      accountName: accountNameOf(service, cells),
      categories: categoryLinks
        .filter((link) => link.transaction === id)
        .map((link) => String(store.getCell(Tables.categories, String(link.category), "name") ?? link.category)),
      parts: parts[id] ?? [],
      sourceRecords: sourceRecords
        .filter(([, record]) => record.transaction === id)
        .map(([recordId, record]) => ({ id: recordId, cells: record })),
    }));
}

export const storedTransactionOf = (service: PlenifyService, transactionId: string): StoredTransaction | undefined =>
  storedTransactionsWhere(service, ({ id }) => id === transactionId)[0];

export const storedRecordHints = (cells: Row): string[] => [
  ...(cells.date === undefined ? ["No date was stored: the file's date couldn't be read when it was uploaded."] : []),
  ...(/Â|Ã/.test(String(cells.description ?? ""))
    ? ["The description has Â or Ã: the file was read as Latin-1 instead of UTF-8."]
    : []),
  ...(cells.transactionType !== undefined && !isTransactionType(cells.transactionType)
    ? [`The type "${String(cells.transactionType)}" is neither INCOME nor EXPENSE.`]
    : []),
];
