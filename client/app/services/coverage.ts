import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { SourceKind, sourceKindOf } from "../models/sources";
import { isoDate } from "./sourceRecords";
import { IncomingRecord, incomingRecordOf } from "./matcher";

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

function periodsOfImports(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  return Object.values(service.store.getTable(Tables.imports))
    .filter((row) => row.source === sourceId && row.fromDate && row.toDate)
    .map((row) => ({ fromDate: String(row.fromDate), toDate: String(row.toDate) }));
}

function periodSyncedBeforeCoverageWasKept(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const cursor = String(service.store.getCell(Tables.sources, sourceId, "cursor") ?? "");
  if (!cursor) return [];
  const [firstDate] = Object.values(service.store.getTable(Tables.sourceRecords))
    .filter((record) => record.source === sourceId && record.bookingDate)
    .map((record) => String(record.bookingDate))
    .sort();
  return firstDate ? [{ fromDate: firstDate, toDate: cursor }] : [];
}

function periodsOfSyncs(service: PlenifyService, sourceId: string): CoveragePeriod[] {
  const stored = Object.values(service.store.getTable(Tables.coveragePeriods))
    .filter((row) => row.source === sourceId)
    .map((row) => ({ fromDate: String(row.fromDate), toDate: String(row.toDate) }));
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

export function flagIfMissingFromCoveringSource(service: PlenifyService, recordId: string) {
  const transactionId = String(service.store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");
  if (!transactionId || !service.store.hasRow(Tables.transactions, transactionId)) return;
  if (isCoveredByAnotherSource(service, incomingRecordOf(service, recordId))) {
    service.store.setCell(Tables.transactions, transactionId, "missingFromCoveringSource", true);
  } else {
    clearMissingFromCoveringSource(service, transactionId);
  }
}

export function clearMissingFromCoveringSource(service: PlenifyService, transactionId: string) {
  service.store.delCell(Tables.transactions, transactionId, "missingFromCoveringSource");
}
