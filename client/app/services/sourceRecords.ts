import dayjs from "dayjs";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { signedAmount, Transaction } from "../models/transaction";
import { DEFAULT_CURRENCY } from "../models/currencies";
import { SourceRecordKind, sourceRecordKindOf } from "../models/sources";

export const legacyRecordId = (transactionId: string) => `legacy:${transactionId}`;
export const manualRecordId = (transactionId: string) => `manual:${transactionId}`;
export const fileRecordIdOf = (sourceId: string, rowIdentity: string) => `file:${sourceId}:${rowIdentity}`;

export const isoDate = (date: Date) => dayjs(date).format("YYYY-MM-DD");

export const localMidnight = (isoDay: string) => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
};

const snapshotOf = (row: Row) => ({
  date: typeof row.date === "number" && Number.isFinite(row.date) ? isoDate(new Date(row.date)) : "",
  amount: typeof row.amount === "number" ? signedAmount(row.amount, String(row.transactionType ?? "")) : NaN,
  currency: String(row.currency || DEFAULT_CURRENCY),
  description: String(row.description ?? ""),
});

export function transactionIdsWithRecord(service: PlenifyService) {
  return new Set(
    Object.values(service.store.getTable(Tables.sourceRecords))
      .filter((record) => record.transaction && record.dismissed !== true)
      .map((record) => String(record.transaction))
  );
}

function recordOwnTransaction(service: PlenifyService, kind: SourceRecordKind, recordId: string, transactionId: string) {
  service.store.setRow(Tables.sourceRecords, recordId, {
    kind,
    ...snapshotOf(service.store.getRow(Tables.transactions, transactionId)),
    transaction: transactionId,
    dismissed: false,
  });
}

export function recordLegacyTransactions(service: PlenifyService) {
  const store = service.store;
  let recorded = 0;
  store.transaction(() => {
    for (const [recordId, record] of Object.entries(store.getTable(Tables.sourceRecords))) {
      if (!record.kind) store.setCell(Tables.sourceRecords, recordId, "kind", sourceRecordKindOf(record));
    }
    const withRecord = transactionIdsWithRecord(service);
    for (const transactionId of store.getRowIds(Tables.transactions)) {
      if (withRecord.has(transactionId)) continue;
      recordOwnTransaction(service, SourceRecordKind.LEGACY, legacyRecordId(transactionId), transactionId);
      recorded++;
    }
    if (recorded) service.updateLastUpdated();
  });
  return recorded;
}

export function addManualTransaction(service: PlenifyService, transaction: Transaction) {
  let transactionId = "";
  service.store.transaction(() => {
    transactionId = Object.keys(service.addTransaction(transaction))[0];
    recordOwnTransaction(service, SourceRecordKind.MANUAL, manualRecordId(transactionId), transactionId);
  });
  return transactionId;
}
