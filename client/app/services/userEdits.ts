import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { TransactionChanges } from "../models/transaction";
import { parsedJson, writeChange } from "./changeHistory";
import { fieldsChangedBetween, splitValueOf, TransactionValues, transactionValuesOf } from "./transactionValues";
import { categoriesOrDefault } from "./parts";

export type EditableField = keyof Omit<TransactionChanges, "id">;

export function editedFieldsOf(service: PlenifyService, transactionId: string): EditableField[] {
  const parsed = parsedJson<unknown>(service.store.getCell(Tables.transactions, transactionId, "editedFields"), []);
  return Array.isArray(parsed) ? (parsed as EditableField[]) : [];
}

const valuesAskedFor = (
  service: PlenifyService,
  { date, tags, split, ...others }: TransactionChanges
): TransactionValues => ({
  ...others,
  ...(date ? { date: date.getTime() } : {}),
  ...(tags ? { tags: categoriesOrDefault(service, tags) } : {}),
  ...(split
    ? {
        split: splitValueOf(
          split.map((part) => ({ ...part, categories: categoriesOrDefault(service, part.categories) }))
        ),
      }
    : {}),
});

export function editTransactionByUser(service: PlenifyService, changes: TransactionChanges, now = Date.now()) {
  if (!service.getTransaction(changes.id)) return service.updateTransaction(changes);
  const before = transactionValuesOf(service, changes.id);
  let result: ReturnType<PlenifyService["updateTransaction"]> = { [changes.id]: changes };
  if (!fieldsChangedBetween(before, valuesAskedFor(service, changes)).length) return result;
  service.store.transaction(() => {
    result = service.updateTransaction(changes);
    const after = transactionValuesOf(service, changes.id);
    const changed = fieldsChangedBetween(before, after);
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
