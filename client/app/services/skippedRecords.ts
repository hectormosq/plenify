import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { comesFromASource, SourceKind, sourceKindOf, sourceRecordKindOf } from "../models/sources";
import { DEFAULT_CURRENCY } from "../models/currencies";
import { incomingRecordOf } from "./sourceRecords";
import { MatchResult, matchNewRecord, transactionOfOwnRecord } from "./matcher";
import { markPossibleMatch } from "./matchesToReview";
import { flagPossibleGapOrDuplicate } from "./coverage";
import { asOneAction } from "./changeHistory";
import { isDismissed, writeRestoreChange } from "./dismissedRecords";

export interface SkippedRecord {
  recordId: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
}

export interface RestoredRecord {
  outcome: MatchResult["outcome"];
  transactionId: string;
  candidates: string[];
}

export function skippedRecordsOf(service: PlenifyService, sourceId: string): SkippedRecord[] {
  return Object.entries(service.store.getTable(Tables.sourceRecords))
    .filter(([, record]) => record.source === sourceId && record.dismissed === true)
    .map(([recordId, record]) => ({
      recordId,
      date: String(record.bookingDate || record.date || ""),
      amount: Number(record.amount),
      currency: String(record.currency || DEFAULT_CURRENCY),
      description: String(record.description ?? ""),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function restoreRecord(service: PlenifyService, recordId: string, now = Date.now()): RestoredRecord | undefined {
  const store = service.store;
  if (!isDismissed(service, recordId)) return undefined;
  if (!comesFromASource(sourceRecordKindOf(store.getRow(Tables.sourceRecords, recordId)))) return undefined;
  const incoming = incomingRecordOf(service, recordId);
  if (!store.hasRow(Tables.accounts, incoming.accountId)) return undefined;
  let restored: RestoredRecord | undefined;
  const restore = () => {
    store.setCell(Tables.sourceRecords, recordId, "dismissed", false);
    const match = matchNewRecord(service, recordId, now);
    const transactionId =
      match.outcome === "joined"
        ? match.transactionId
        : transactionOfOwnRecord(
            service,
            recordId,
            { accountId: incoming.accountId, sample: incoming.sample, currency: incoming.currency },
            now
          );
    store.setCell(Tables.sourceRecords, recordId, "transaction", transactionId);
    if (match.outcome === "toReview") markPossibleMatch(service, transactionId);
    if (match.outcome !== "joined") flagPossibleGapOrDuplicate(service, transactionId);
    writeRestoreChange(service, recordId, transactionId, now);
    service.updateLastUpdated();
    restored = { outcome: match.outcome, transactionId, candidates: match.candidates };
  };
  store.transaction(() => asOneAction(service, restore));
  return restored;
}

export function sourceNameOf(service: PlenifyService, sourceId: string) {
  const source = service.store.getRow(Tables.sources, sourceId);
  const accountName = String(service.store.getCell(Tables.accounts, String(source.account ?? ""), "name") ?? "");
  if (sourceKindOf(source) === SourceKind.FILE) return `files uploaded into ${accountName}`;
  return [accountName || String(source.name ?? ""), String(source.ibanMasked ?? "")].filter(Boolean).join(" ");
}
