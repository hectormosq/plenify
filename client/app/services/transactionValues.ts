import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { v4 } from "uuid";
import { isoDate } from "./sourceRecords";
import { partsOf } from "./parts";
import { SplitPart } from "../models/transaction";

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
  "split",
] as const;

export type TransactionField = (typeof TRANSACTION_FIELDS)[number];

export type TransactionValues = Record<string, unknown>;

export function setCategories(service: PlenifyService, transactionId: string, categories: string[]) {
  service.deleteTransactionCategories(transactionId);
  for (const category of categories) {
    service.store.setRow(Tables.transactionCategories, v4(), { transaction: transactionId, category });
  }
}

export function categoriesOf(service: PlenifyService, transactionId: string) {
  return Object.values(service.store.getTable(Tables.transactionCategories))
    .filter((row) => row.transaction === transactionId)
    .map((row) => String(row.category));
}

export const splitValueOf = (parts: SplitPart[]) => (parts.length ? parts : "");

export function transactionValuesOf(service: PlenifyService, transactionId: string): TransactionValues {
  const row = service.store.getRow(Tables.transactions, transactionId);
  const storedElsewhere: TransactionValues = {
    tags: categoriesOf(service, transactionId),
    split: splitValueOf(partsOf(service, transactionId)),
  };
  return Object.fromEntries(TRANSACTION_FIELDS.map((field) => [field, storedElsewhere[field] ?? row[field] ?? ""]));
}

const comparablePart = ({ id, amount, categories, excluded }: SplitPart) => [
  id,
  amount,
  [...categories].sort(),
  excluded,
];

const comparable = (field: TransactionField, value: unknown) => {
  if (field === "date" && typeof value === "number") return isoDate(new Date(value));
  if (field === "split") return Array.isArray(value) ? JSON.stringify(value.map(comparablePart)) : value;
  return Array.isArray(value) ? [...value].sort().join("|") : value;
};

export const fieldsChangedBetween = (before: TransactionValues, after: TransactionValues) =>
  TRANSACTION_FIELDS.filter(
    (field) =>
      before[field] !== undefined &&
      after[field] !== undefined &&
      comparable(field, before[field]) !== comparable(field, after[field])
  );

export function changedValuesOf(before: TransactionValues, after: TransactionValues, fields: TransactionField[]) {
  const changed = fieldsChangedBetween(before, after).filter((field) => fields.includes(field));
  const only = (values: TransactionValues) => Object.fromEntries(changed.map((field) => [field, values[field]]));
  return { before: only(before), after: only(after) };
}
