import { v4 } from "uuid";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { SourceKind, SourceRecordKind, sourceKindOf } from "../models/sources";
import { isValidDate } from "../models/transaction";
import { fileRecordIdOf, incomingRecordOf, isoDate } from "./sourceRecords";
import { candidatesFor, releaseJoinedRecord } from "./matcher";
import { clearPossibleMatch, markPossibleMatch } from "./matchesToReview";
import { flagPossibleGapOrDuplicate, rowsNotReviewed } from "./coverage";
import { accountName } from "./accounts";
import { asOneAction } from "./changeHistory";
import { dismissRecord, writeRestoreChange } from "./dismissedRecords";

export interface FileRow {
  date: Date;
  amount: number;
  description: string;
  currency?: string;
  balanceAfter?: number;
}

export interface ImportView {
  id: string;
  sourceId: string;
  fileName: string;
  fileHash: string;
  createdTs: number;
  fromDate?: string;
  toDate?: string;
}

export interface ImportCounts {
  new: number;
  joined: number;
  alreadySeen?: number;
  skipped: number;
  notReviewed: number;
}

export type ImportWithCounts = ImportView & { counts: ImportCounts };

export interface FileSourceView {
  id: string;
  accountName: string;
  imports: ImportWithCounts[];
}

function hash53(text: string, seed: number) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, "0");
}

export const contentHash = (text: string) => `${hash53(text, 1)}${hash53(text, 2)}`;

export const fileContentHash = (rows: string[][]) => contentHash(JSON.stringify(rows));

const rowContent = ({ date, amount, description, balanceAfter }: FileRow) =>
  JSON.stringify([
    isValidDate(date) ? isoDate(date) : "",
    String(amount),
    description.trim(),
    balanceAfter === undefined ? "" : String(balanceAfter),
  ]);

export function rowIdentities(rows: FileRow[]) {
  const occurrences = new Map<string, number>();
  return rows.map((row) => {
    const rowHash = contentHash(rowContent(row));
    const occurrence = occurrences.get(rowHash) ?? 0;
    occurrences.set(rowHash, occurrence + 1);
    return `${rowHash}#${occurrence}`;
  });
}

export const fileSourceIdOf = (accountId: string) => `file-source:${accountId}`;

const isFileSourceOf = (source: Record<string, unknown>, accountId: string) =>
  sourceKindOf(source) === SourceKind.FILE && source.account === accountId;

export function findFileSource(service: PlenifyService, accountId: string) {
  const sources = service.store.getTable(Tables.sources);
  return Object.keys(sources).find((id) => isFileSourceOf(sources[id], accountId));
}

export function fileSourceFor(service: PlenifyService, accountId: string) {
  const existing = findFileSource(service, accountId);
  if (existing) return existing;
  const sourceId = fileSourceIdOf(accountId);
  service.store.setRow(Tables.sources, sourceId, {
    sourceKind: SourceKind.FILE,
    account: accountId,
    sample: service.store.getCell(Tables.accounts, accountId, "sample") === true,
  });
  return sourceId;
}

const importViewOf = (id: string, row: Record<string, unknown>): ImportView => ({
  id,
  sourceId: String(row.source ?? ""),
  fileName: String(row.fileName ?? ""),
  fileHash: String(row.fileHash ?? ""),
  createdTs: Number(row.createdTs ?? 0),
  ...(row.fromDate ? { fromDate: String(row.fromDate) } : {}),
  ...(row.toDate ? { toDate: String(row.toDate) } : {}),
});

export const importExists = (service: PlenifyService, importId: string | undefined) =>
  !!importId && service.store.hasRow(Tables.imports, importId);

function importsOfSource(service: PlenifyService, sourceId: string): ImportView[] {
  return Object.entries(service.store.getTable(Tables.imports))
    .filter(([, row]) => row.source === sourceId)
    .map(([id, row]) => importViewOf(id, row))
    .sort((a, b) => a.createdTs - b.createdTs);
}

export function listImports(service: PlenifyService, accountId: string): ImportView[] {
  const sourceId = findFileSource(service, accountId);
  return sourceId ? importsOfSource(service, sourceId) : [];
}

const matchKey = (recordId: string, transactionId: unknown) => `${recordId}|${transactionId}`;

const matchesEverMade = (service: PlenifyService) =>
  new Set(
    Object.values(service.store.getTable(Tables.changes))
      .filter((change) => change.action === "match")
      .map((change) => matchKey(String(change.record), change.transaction))
  );

function importCounts(service: PlenifyService, importId: string, matches: ReadonlySet<string>): ImportCounts {
  const alreadySeenCount = service.store.getCell(Tables.imports, importId, "alreadySeenCount");
  const counts: ImportCounts = {
    new: 0,
    joined: 0,
    alreadySeen: alreadySeenCount === undefined ? undefined : Number(alreadySeenCount),
    skipped: 0,
    notReviewed: rowsNotReviewed(service, importId),
  };
  for (const [recordId, record] of recordsOfImport(service, importId)) {
    if (record.dismissed === true) counts.skipped++;
    else if (matches.has(matchKey(recordId, record.transaction))) counts.joined++;
    else counts.new++;
  }
  return counts;
}

export function listFileSources(service: PlenifyService): FileSourceView[] {
  const matches = matchesEverMade(service);
  return Object.entries(service.store.getTable(Tables.sources))
    .filter(([, source]) => sourceKindOf(source) === SourceKind.FILE)
    .map(([id, source]) => ({
      id,
      accountName: accountName(service, String(source.account ?? "")),
      imports: importsOfSource(service, id).map((view) => ({ ...view, counts: importCounts(service, view.id, matches) })),
    }))
    .sort((a, b) => a.accountName.localeCompare(b.accountName));
}

export const firstImportOfFile = (service: PlenifyService, accountId: string, fileHash: string) =>
  listImports(service, accountId).find((view) => view.fileHash === fileHash);

export interface NewImport {
  accountId: string;
  fileName: string;
  fileHash: string;
  rows: FileRow[];
  alreadySeenCount?: number;
}

export function startImport(service: PlenifyService, newImport: NewImport, now = Date.now()) {
  const importId = v4();
  const dates = newImport.rows
    .map((row) => row.date)
    .filter(isValidDate)
    .map(isoDate)
    .sort();
  service.store.transaction(() => {
    service.store.setRow(Tables.imports, importId, {
      source: fileSourceFor(service, newImport.accountId),
      fileName: newImport.fileName,
      fileHash: newImport.fileHash,
      ...(dates.length ? { fromDate: dates[0], toDate: dates[dates.length - 1] } : {}),
      rowCount: newImport.rows.filter((row) => Number.isFinite(row.amount)).length,
      alreadySeenCount: newImport.alreadySeenCount ?? 0,
      createdTs: now,
    });
    service.updateLastUpdated();
  });
  return importId;
}

function recordsOfImport(service: PlenifyService, importId: string) {
  return Object.entries(service.store.getTable(Tables.sourceRecords)).filter(([, record]) => record.import === importId);
}

interface FileRowRecord {
  sourceId: string;
  recordId: string;
  existing?: Record<string, unknown>;
}

function fileRowRecordOf(service: PlenifyService, importId: string, rowIdentity: string): FileRowRecord | undefined {
  const sourceId = String(service.store.getCell(Tables.imports, importId, "source") ?? "");
  if (!sourceId) return undefined;
  const existing = recordsOfImport(service, importId).find(([, record]) => record.rowIdentity === rowIdentity);
  return { sourceId, recordId: existing?.[0] ?? fileRecordIdOf(sourceId, rowIdentity), existing: existing?.[1] };
}

const fileRecordCells = (sourceId: string, importId: string, rowIdentity: string, row: FileRow, transactionId: string) => ({
  kind: SourceRecordKind.FILE,
  source: sourceId,
  import: importId,
  rowIdentity,
  date: isValidDate(row.date) ? isoDate(row.date) : "",
  amount: row.amount,
  ...(row.currency ? { currency: row.currency } : {}),
  description: row.description,
  transaction: transactionId,
  dismissed: false,
});

export function recordFileRow(
  service: PlenifyService,
  importId: string,
  rowIdentity: string,
  row: FileRow,
  transactionId: string,
  now = Date.now()
) {
  const fileRowRecord = fileRowRecordOf(service, importId, rowIdentity);
  if (!fileRowRecord) return undefined;
  const { sourceId, recordId, existing } = fileRowRecord;
  if (existing && existing.transaction !== transactionId) releaseJoinedRecord(service, recordId, now);
  service.store.setRow(Tables.sourceRecords, recordId, fileRecordCells(sourceId, importId, rowIdentity, row, transactionId));
  if (existing?.dismissed === true) writeRestoreChange(service, recordId, transactionId, now);
  service.updateLastUpdated();
  return recordId;
}

export function skipFileRow(service: PlenifyService, importId: string, rowIdentity: string, row: FileRow, now = Date.now()) {
  const fileRowRecord = fileRowRecordOf(service, importId, rowIdentity);
  if (!fileRowRecord) return undefined;
  const { sourceId, recordId, existing } = fileRowRecord;
  if (existing?.dismissed === true) return recordId;
  const store = service.store;
  store.transaction(() => {
    const formerTransaction = String(existing?.transaction ?? "");
    asOneAction(service, () => {
      if (existing) releaseJoinedRecord(service, recordId, now);
      else store.setRow(Tables.sourceRecords, recordId, fileRecordCells(sourceId, importId, rowIdentity, row, ""));
      dismissRecord(service, recordId, now, formerTransaction);
    });
    service.updateLastUpdated();
  });
  return recordId;
}

export function rowsAlreadyUploaded(
  service: PlenifyService,
  accountId: string,
  identities: string[],
  currentImportId?: string
) {
  const sourceId = findFileSource(service, accountId);
  if (!sourceId) return new Set<number>();
  const seen = new Set(
    Object.values(service.store.getTable(Tables.sourceRecords))
      .filter((record) => record.source === sourceId && record.import !== currentImportId && record.rowIdentity)
      .map((record) => String(record.rowIdentity))
  );
  return new Set(identities.flatMap((identity, index) => (seen.has(identity) ? [index] : [])));
}

export function moveImportToAccount(service: PlenifyService, importId: string, accountId: string, alreadySeenCount = 0) {
  const store = service.store;
  if (!store.hasRow(Tables.imports, importId)) return;
  store.transaction(() => {
    const sourceId = fileSourceFor(service, accountId);
    const matches = matchesEverMade(service);
    store.setPartialRow(Tables.imports, importId, { source: sourceId, alreadySeenCount });
    for (const [recordId] of recordsOfImport(service, importId)) {
      store.setCell(Tables.sourceRecords, recordId, "source", sourceId);
    }
    for (const [recordId, record] of recordsOfImport(service, importId)) {
      const transactionId = String(record.transaction ?? "");
      if (!transactionId || matches.has(matchKey(recordId, transactionId))) continue;
      if (candidatesFor(service, incomingRecordOf(service, recordId)).length) markPossibleMatch(service, transactionId);
      else clearPossibleMatch(service, transactionId);
      flagPossibleGapOrDuplicate(service, transactionId);
    }
    service.updateLastUpdated();
  });
}

export function discardImport(service: PlenifyService, importId: string) {
  const store = service.store;
  store.transaction(() => {
    for (const [recordId] of recordsOfImport(service, importId)) store.delRow(Tables.sourceRecords, recordId);
    store.delRow(Tables.imports, importId);
    service.updateLastUpdated();
  });
}

export function discardImportIfEmpty(service: PlenifyService, importId: string) {
  if (recordsOfImport(service, importId).length === 0) discardImport(service, importId);
}

export function foldFileSourcesOf(service: PlenifyService, accountId: string) {
  const store = service.store;
  const sources = store.getTable(Tables.sources);
  const [kept, ...folded] = Object.keys(sources)
    .filter((id) => isFileSourceOf(sources[id], accountId))
    .sort((a, b) => Number(b === fileSourceIdOf(accountId)) - Number(a === fileSourceIdOf(accountId)));
  if (!kept) return;
  const foldedIds = new Set(folded);
  for (const table of [Tables.imports, Tables.sourceRecords] as const) {
    for (const [rowId, row] of Object.entries(store.getTable(table))) {
      if (foldedIds.has(String(row.source))) store.setCell(table, rowId, "source", kept);
    }
  }
  for (const sourceId of folded) store.delRow(Tables.sources, sourceId);
}
