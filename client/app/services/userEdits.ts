import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { Transaction, TransactionChanges } from "../models/transaction";

export type EditableField = keyof Omit<TransactionChanges, "id">;

export function editedFieldsOf(service: PlenifyService, transactionId: string): EditableField[] {
  try {
    const parsed: unknown = JSON.parse(String(service.store.getCell(Tables.transactions, transactionId, "editedFields") ?? "[]"));
    return Array.isArray(parsed) ? (parsed as EditableField[]) : [];
  } catch {
    return [];
  }
}

const comparable = (value: unknown) =>
  value instanceof Date ? value.getTime() : Array.isArray(value) ? value.join("|") : value;

function fieldsChangedBy(current: Transaction, changes: TransactionChanges): EditableField[] {
  return (Object.keys(changes) as (keyof TransactionChanges)[]).filter(
    (field): field is EditableField =>
      field !== "id" &&
      changes[field] !== undefined &&
      comparable(changes[field]) !== comparable(current[field as keyof Transaction])
  );
}

export function editTransactionByUser(service: PlenifyService, changes: TransactionChanges) {
  const current = service.getTransaction(changes.id);
  if (!current) return service.updateTransaction(changes);
  const edited = new Set([...editedFieldsOf(service, changes.id), ...fieldsChangedBy(current, changes)]);
  let result: ReturnType<PlenifyService["updateTransaction"]> = {};
  service.store.transaction(() => {
    result = service.updateTransaction(changes);
    if (edited.size) service.store.setCell(Tables.transactions, changes.id, "editedFields", JSON.stringify([...edited]));
  });
  return result;
}
