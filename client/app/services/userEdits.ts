import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { TransactionChanges } from "../models/transaction";
import { SourceRecordKind, sourceRecordKindOf } from "../models/sources";
import { liveRecordsOf } from "./sourceRecords";
import { attentionProblemsOf } from "./storedTransactions";
import { asOneAction, parsedJson, writeChange } from "./changeHistory";
import { fieldsChangedBetween, splitValueOf, TransactionValues, transactionValuesOf } from "./transactionValues";
import { categoriesOrDefault } from "./parts";
import { followedTransactionOf } from "./linkedTransactions";

const FIXING_KINDS = [SourceRecordKind.BANK, SourceRecordKind.FILE];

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

const FIELDS_A_RECORD_FIXES = ["amount", "transactionType"];

export const isFixedByARecord = (service: PlenifyService, transactionId: string, fields: string[]) =>
  fields.some((field) => FIELDS_A_RECORD_FIXES.includes(field)) && isAmountAndTypeFixed(service, transactionId);

export function isAmountAndTypeFixed(service: PlenifyService, transactionId: string) {
  const hasBankOrFileRecord = liveRecordsOf(service, transactionId).some(([, record]) =>
    FIXING_KINDS.includes(sourceRecordKindOf(record))
  );
  const problems = attentionProblemsOf(service.store.getRow(Tables.transactions, transactionId));
  return hasBankOrFileRecord && !problems.some((problem) => problem === "No valid amount" || problem === "Unknown type");
}

export function editTransactionByUser(service: PlenifyService, changes: TransactionChanges, now = Date.now()) {
  if (!service.getTransaction(changes.id)) return service.updateTransaction(changes);
  const before = transactionValuesOf(service, changes.id);
  let result: ReturnType<PlenifyService["updateTransaction"]> = { [changes.id]: changes };
  const asked = fieldsChangedBetween(before, valuesAskedFor(service, changes));
  if (!asked.length) return result;
  if (followedTransactionOf(service, changes.id)) {
    throw new Error("This Transaction follows the other side of its Transfer and can't be edited on its own.");
  }
  if (isFixedByARecord(service, changes.id, asked)) {
    throw new Error("The amount and type of a Transaction with a bank or file record can't be edited.");
  }
  const record = () => {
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
  };
  service.store.transaction(() => asOneAction(service, record));
  return result;
}
