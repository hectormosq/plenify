import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { isoDate } from "./sourceRecords";

export const TRANSACTION_FIELDS = [
  "amount",
  "currency",
  "date",
  "description",
  "notes",
  "tags",
  "accountId",
  "transactionType",
  "mark",
] as const;

export type TransactionField = (typeof TRANSACTION_FIELDS)[number];

export type TransactionValues = Record<string, unknown>;

export function categoriesOf(service: PlenifyService, transactionId: string) {
  return Object.values(service.store.getTable(Tables.transactionCategories))
    .filter((row) => row.transaction === transactionId)
    .map((row) => String(row.category));
}

export function transactionValuesOf(service: PlenifyService, transactionId: string): TransactionValues {
  const row = service.store.getRow(Tables.transactions, transactionId);
  return Object.fromEntries(
    TRANSACTION_FIELDS.map((field) => [field, field === "tags" ? categoriesOf(service, transactionId) : row[field] ?? ""])
  );
}

const comparable = (field: TransactionField, value: unknown) => {
  if (field === "date" && typeof value === "number") return isoDate(new Date(value));
  return Array.isArray(value) ? [...value].sort().join("|") : value;
};

export const fieldsChangedBetween = (before: TransactionValues, after: TransactionValues) =>
  TRANSACTION_FIELDS.filter(
    (field) =>
      before[field] !== undefined &&
      after[field] !== undefined &&
      comparable(field, before[field]) !== comparable(field, after[field])
  );
