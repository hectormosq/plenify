import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { TransactionChanges } from "../models/transaction";
import { parsedJson, writeChange } from "./changeHistory";
import { fieldsChangedBetween, TransactionValues, transactionValuesOf } from "./transactionValues";

export type EditableField = keyof Omit<TransactionChanges, "id">;

export function editedFieldsOf(service: PlenifyService, transactionId: string): EditableField[] {
  const parsed = parsedJson<unknown>(service.store.getCell(Tables.transactions, transactionId, "editedFields"), []);
  return Array.isArray(parsed) ? (parsed as EditableField[]) : [];
}

export function editTransactionByUser(service: PlenifyService, changes: TransactionChanges, now = Date.now()) {
  if (!service.getTransaction(changes.id)) return service.updateTransaction(changes);
  let result: ReturnType<PlenifyService["updateTransaction"]> = {};
  service.store.transaction(() => {
    const before = transactionValuesOf(service, changes.id);
    result = service.updateTransaction(changes);
    const after = transactionValuesOf(service, changes.id);
    const changed = fieldsChangedBetween(before, after);
    if (!changed.length) return;
    const onlyChanged = (values: TransactionValues) => Object.fromEntries(changed.map((field) => [field, values[field]]));
    const edited = new Set([...editedFieldsOf(service, changes.id), ...changed]);
    service.store.setCell(Tables.transactions, changes.id, "editedFields", JSON.stringify([...edited]));
    writeChange(
      service,
      changes.id,
      "edit",
      { automatic: false, before: onlyChanged(before), after: onlyChanged(after) },
      now
    );
  });
  return result;
}
