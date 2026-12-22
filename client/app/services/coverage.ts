import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import type { Row } from "tinybase";
import { comesFromASource, SourceKind, sourceKindOf, sourceRecordKindOf } from "../models/sources";
import { IncomingRecord, incomingRecordOf, isoDate, liveRecordsOf } from "./sourceRecords";

export interface CoveragePeriod {
  fromDate: string;
  toDate: string;
}

const byStart = (a: CoveragePeriod, b: CoveragePeriod) =>
  a.fromDate.localeCompare(b.fromDate) || a.toDate.localeCompare(b.toDate);

const latest = (a: string, b: string) => (a > b ? a : b);

function joinOverlapping(periods: CoveragePeriod[]) {
  const joined: CoveragePeriod[] = [];
  for (const period of [...periods].sort(byStart)) {
    const previous = joined[joined.length - 1];
    const overlaps = previous && (period.fromDate < previous.toDate || period.fromDate === previous.fromDate);
    if (overlaps) previous.toDate = latest(previous.toDate, period.toDate);
    else joined.push({ ...period });
  }
  return joined;
}

const periodOf = (row: Row): CoveragePeriod => ({ fromDate: String(row.fromDate), toDate: String(row.toDate) });

function recordsPerImport(service: PlenifyService) {
  const counts = new Map<string, number>();
  for (const { import: importId } of Object.values(service.store.getTable(Tables.sourceRecords))) {
    if (importId) counts.set(String(importId), (counts.get(String(importId)) ?? 0) + 1);
  }
  return counts;
}

export function rowsNotReviewed(service: PlenifyService, importId: string, recordCounts = recordsPerImport(service)) {
  const { rowCount, alreadySeenCount } = service.store.getRow(Tables.imports, importId);
  if (rowCount === undefined) return 0;
  return Math.max(0, Number(rowCount) - Number(alreadySeenCount ?? 0) - (recordCounts.get(importId) ?? 0));
}

function periodsOfImports(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const imports = Object.entries(service.store.getTable(Tables.imports)).filter(
    ([, row]) => row.source === sourceId && row.fromDate && row.toDate
  );
  if (!imports.length) return [];
  const recordCounts = recordsPerImport(service);
  return imports
    .filter(([importId]) => rowsNotReviewed(service, importId, recordCounts) === 0)
    .map(([, row]) => periodOf(row));
}

export const isStillKept = (service: PlenifyService, record: Row) =>
  record.dismissed === true || service.store.hasRow(Tables.transactions, String(record.transaction));

function periodSyncedBeforeCoverageWasKept(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const cursor = String(service.store.getCell(Tables.sources, sourceId, "cursor") ?? "");
  if (!cursor) return [];
  const [firstDate] = Object.values(service.store.getTable(Tables.sourceRecords))
    .filter((record) => record.source === sourceId && record.bookingDate && isStillKept(service, record))
    .map((record) => String(record.bookingDate))
    .sort();
  return firstDate ? [{ fromDate: firstDate, toDate: cursor }] : [];
}

function periodsOfSyncs(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const stored = Object.values(service.store.getTable(Tables.coveragePeriods))
    .filter((row) => row.source === sourceId)
    .map(periodOf);
  return stored.length ? stored : periodSyncedBeforeCoverageWasKept(service, sourceId);
}

export function coveragePeriodsOf(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const isFile = sourceKindOf(service.store.getRow(Tables.sources, sourceId)) === SourceKind.FILE;
  return joinOverlapping(isFile ? periodsOfImports(service, sourceId) : periodsOfSyncs(service, sourceId));
}

const storePeriod = (service: PlenifyService, sourceId: string, { fromDate, toDate }: CoveragePeriod) =>
  service.store.setRow(Tables.coveragePeriods, `${sourceId}:${fromDate}`, { source: sourceId, fromDate, toDate });

export function recordCompleteSync(
  service: PlenifyService,
  sourceId: string,
  periodsBefore: CoveragePeriod[],
  deliveredDates: string[],
  now: number
) {
  const [firstDelivered] = [...deliveredDates].sort();
  if (!firstDelivered) return;
  const last = periodsBefore[periodsBefore.length - 1];
  const reachesBack = !!last && firstDelivered <= last.toDate;
  storePeriod(service, sourceId, {
    fromDate: reachesBack ? last.fromDate : firstDelivered,
    toDate: latest(isoDate(new Date(now)), reachesBack ? last.toDate : firstDelivered),
  });
  for (const period of reachesBack ? periodsBefore.slice(0, -1) : periodsBefore) storePeriod(service, sourceId, period);
}

const isFullDayOf = (date: string, { fromDate, toDate }: CoveragePeriod) => fromDate < date && date < toDate;

function isCoveredByAnotherSource(service: PlenifyService, { sourceId, accountId, sample, date }: IncomingRecord) {
  return Object.entries(service.store.getTable(Tables.sources)).some(
    ([otherId, other]) =>
      otherId !== sourceId &&
      other.account === accountId &&
      (other.sample === true) === sample &&
      coveragePeriodsOf(service, otherId).some((period) => isFullDayOf(date, period))
  );
}

export function clearPossibleGapOrDuplicate(service: PlenifyService, transactionId: string) {
  service.store.delCell(Tables.transactions, transactionId, "possibleGapOrDuplicate");
}

export function flagPossibleGapOrDuplicate(service: PlenifyService, transactionId: string) {
  const store = service.store;
  if (!store.hasRow(Tables.transactions, transactionId)) return;
  const records = liveRecordsOf(service, transactionId);
  const flagged =
    records.length === 1 &&
    comesFromASource(sourceRecordKindOf(records[0][1])) &&
    store.getCell(Tables.transactions, transactionId, "possibleMatch") !== true &&
    isCoveredByAnotherSource(service, incomingRecordOf(service, records[0][0]));
  if (flagged) store.setCell(Tables.transactions, transactionId, "possibleGapOrDuplicate", true);
  else clearPossibleGapOrDuplicate(service, transactionId);
}
