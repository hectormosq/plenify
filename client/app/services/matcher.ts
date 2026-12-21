import dayjs from "dayjs";
import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { signedAmount, Transaction, TransactionType } from "../models/transaction";
import { currency as Currency, DEFAULT_CURRENCY } from "../models/currencies";
import { SourceKind, sourceKindOf, SourceRecordKind, sourceRecordKindOf } from "../models/sources";
import { isoDate } from "./sourceRecords";
import { editedFieldsOf } from "./userEdits";

export interface IncomingRecord {
  kind: SourceRecordKind;
  sourceId: string;
  accountId: string;
  sample: boolean;
  date: string;
  amount: number;
  currency: string;
  description: string;
}

export interface Candidate {
  transactionId: string;
  typedByHand: boolean;
}

export type MatchResult =
  | { outcome: "joined"; transactionId: string; candidates: string[] }
  | { outcome: "toReview"; candidates: string[] }
  | { outcome: "new"; candidates: string[] };

const cents = (amount: number) => Math.round(amount * 100);

const recordDate = (record: Row) => String(record.bookingDate || record.date || "");

function liveRecordsOf(service: PlenifyService, transactionId: string) {
  return Object.entries(service.store.getTable(Tables.sourceRecords)).filter(
    ([, record]) => record.transaction === transactionId && record.dismissed !== true
  );
}

export function incomingRecordOf(service: PlenifyService, recordId: string): IncomingRecord {
  const record = service.store.getRow(Tables.sourceRecords, recordId);
  const sourceId = String(record.source ?? "");
  const source = service.store.getRow(Tables.sources, sourceId);
  return {
    kind: sourceRecordKindOf(record),
    sourceId,
    accountId: String(source.account ?? ""),
    sample: source.sample === true,
    date: recordDate(record),
    amount: Number(record.amount),
    currency: String(record.currency || DEFAULT_CURRENCY),
    description: String(record.description ?? ""),
  };
}

const wordsOf = (text: string) =>
  new Set(
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLocaleLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
  );

export function descriptionSimilarity(a: string, b: string) {
  const wordsA = wordsOf(a);
  const wordsB = wordsOf(b);
  const shared = [...wordsA].filter((word) => wordsB.has(word)).length;
  const all = new Set([...wordsA, ...wordsB]).size;
  return all ? shared / all : 0;
}

const transactionDay = (transaction: Row) => isoDate(new Date(Number(transaction.date)));

const daysBetween = (a: string, b: string) => Math.abs(dayjs(a).diff(dayjs(b), "day"));

export function candidatesFor(service: PlenifyService, incoming: IncomingRecord): Candidate[] {
  const ranked: (Candidate & { similarity: number; dayDistance: number })[] = [];
  for (const [transactionId, transaction] of Object.entries(service.store.getTable(Tables.transactions))) {
    if (transaction.accountId !== incoming.accountId) continue;
    if ((transaction.sample === true) !== incoming.sample) continue;
    if (String(transaction.currency || DEFAULT_CURRENCY) !== incoming.currency) continue;
    const amount = signedAmount(Number(transaction.amount), String(transaction.transactionType ?? ""));
    if (cents(amount) !== cents(incoming.amount)) continue;
    const records = liveRecordsOf(service, transactionId).map(([, record]) => record);
    if (records.some((record) => record.source === incoming.sourceId)) continue;
    const typedByHand = records.some((record) => sourceRecordKindOf(record) === SourceRecordKind.MANUAL);
    const dayDistance = daysBetween(transactionDay(transaction), incoming.date);
    if (dayDistance > (typedByHand ? 3 : 1)) continue;
    ranked.push({
      transactionId,
      typedByHand,
      dayDistance,
      similarity: descriptionSimilarity(String(transaction.description ?? ""), incoming.description),
    });
  }
  return ranked
    .sort((a, b) => b.similarity - a.similarity || a.dayDistance - b.dayDistance)
    .map(({ transactionId, typedByHand }) => ({ transactionId, typedByHand }));
}

interface Decision {
  automatic: boolean;
  candidates: string[];
  secondsToDecide?: number;
}

const precedenceFields = (row: Row) => ({ date: row.date, description: row.description });

function writeChange(
  service: PlenifyService,
  transactionId: string,
  action: string,
  change: { automatic: boolean; record: string; candidates?: string[]; chosen?: string; secondsToDecide?: number; before?: object; after?: object },
  now = Date.now()
) {
  service.store.setRow(Tables.changes, v4(), {
    transaction: transactionId,
    action,
    automatic: change.automatic,
    record: change.record,
    candidates: JSON.stringify(change.candidates ?? []),
    chosen: change.chosen ?? "",
    secondsToDecide: change.secondsToDecide ?? 0,
    before: JSON.stringify(change.before ?? {}),
    after: JSON.stringify(change.after ?? {}),
    ts: now,
  });
}

const DATE_RANK: Record<SourceRecordKind, number> = {
  [SourceRecordKind.BANK]: 3,
  [SourceRecordKind.FILE]: 2,
  [SourceRecordKind.LEGACY]: 1,
  [SourceRecordKind.MANUAL]: 1,
};

export const localMidnight = (isoDay: string) => {
  const [y, m, d] = isoDay.split("-").map(Number);
  return new Date(y, m - 1, d);
};

function takeValuesOfJoiningRecord(service: PlenifyService, recordId: string, transactionId: string) {
  const store = service.store;
  const record = store.getRow(Tables.sourceRecords, recordId);
  const kind = sourceRecordKindOf(record);
  const otherKinds = liveRecordsOf(service, transactionId)
    .filter(([id]) => id !== recordId)
    .map(([, other]) => sourceRecordKindOf(other));
  const locked = new Set(editedFieldsOf(service, transactionId));
  const date = recordDate(record);
  if (!locked.has("date") && date && otherKinds.every((other) => DATE_RANK[kind] > DATE_RANK[other])) {
    store.setCell(Tables.transactions, transactionId, "date", localMidnight(date).getTime());
  }
  if (!locked.has("description") && kind === SourceRecordKind.BANK && !otherKinds.includes(SourceRecordKind.BANK)) {
    store.setCell(Tables.transactions, transactionId, "description", String(record.description ?? ""));
  }
}

export function joinRecord(service: PlenifyService, recordId: string, transactionId: string, decision: Decision) {
  const store = service.store;
  store.transaction(() => {
    const before = precedenceFields(store.getRow(Tables.transactions, transactionId));
    store.setCell(Tables.sourceRecords, recordId, "transaction", transactionId);
    takeValuesOfJoiningRecord(service, recordId, transactionId);
    if (decision.automatic) store.setCell(Tables.transactions, transactionId, "matchedAutomatically", true);
    writeChange(service, transactionId, "match", {
      automatic: decision.automatic,
      record: recordId,
      candidates: decision.candidates,
      chosen: transactionId,
      secondsToDecide: decision.secondsToDecide,
      before,
      after: precedenceFields(store.getRow(Tables.transactions, transactionId)),
    });
    service.updateLastUpdated();
  });
}

export type ChangeAction = "match" | "undoMatch" | "detach";

export interface ChangeView {
  id: string;
  transaction: string;
  action: ChangeAction;
  automatic: boolean;
  record: string;
  candidates: string[];
  chosen: string;
  secondsToDecide: number;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  ts: number;
}

const parsedJson = <T>(text: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(text ?? "")) as T;
  } catch {
    return fallback;
  }
};

const changeViewOf = (id: string, row: Row): ChangeView => ({
  id,
  transaction: String(row.transaction ?? ""),
  action: String(row.action ?? "") as ChangeAction,
  automatic: row.automatic === true,
  record: String(row.record ?? ""),
  candidates: parsedJson<string[]>(row.candidates, []),
  chosen: String(row.chosen ?? ""),
  secondsToDecide: Number(row.secondsToDecide ?? 0),
  before: parsedJson<Record<string, unknown>>(row.before, {}),
  after: parsedJson<Record<string, unknown>>(row.after, {}),
  ts: Number(row.ts ?? 0),
});

export function changesOf(service: PlenifyService, transactionId: string): ChangeView[] {
  return Object.entries(service.store.getTable(Tables.changes))
    .filter(([, row]) => row.transaction === transactionId)
    .map(([id, row]) => changeViewOf(id, row))
    .sort((a, b) => a.ts - b.ts);
}

const lastMatchOf = (service: PlenifyService, transactionId: string, recordId: string) =>
  changesOf(service, transactionId)
    .filter((change) => change.action === "match" && change.record === recordId)
    .pop();

const isDetachable = (kind: SourceRecordKind) => kind !== SourceRecordKind.MANUAL;

const RESTORABLE_FIELDS = ["date", "description", "notes", "transactionType"] as const;

function categoriesOf(service: PlenifyService, transactionId: string) {
  return Object.values(service.store.getTable(Tables.transactionCategories))
    .filter((row) => row.transaction === transactionId)
    .map((row) => String(row.category));
}

function setCategories(service: PlenifyService, transactionId: string, categories: string[]) {
  service.deleteTransactionCategories(transactionId);
  for (const category of categories) {
    service.store.setRow(Tables.transactionCategories, v4(), { transaction: transactionId, category });
  }
}

const sameCategories = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function restoreValuesBeforeMatch(service: PlenifyService, transactionId: string, match: ChangeView | undefined) {
  if (!match) return;
  const locked = new Set<string>(editedFieldsOf(service, transactionId));
  const current = service.store.getRow(Tables.transactions, transactionId);
  for (const field of RESTORABLE_FIELDS) {
    if (locked.has(field) || current[field] !== match.after[field] || match.before[field] === undefined) continue;
    service.store.setCell(Tables.transactions, transactionId, field, match.before[field] as string | number);
  }
  const categoriesBefore = match.before.tags;
  if (Array.isArray(categoriesBefore) && !locked.has("tags") && sameCategories(categoriesOf(service, transactionId), match.after.tags)) {
    setCategories(service, transactionId, categoriesBefore.map(String));
  }
}

interface AbsorbedTransaction {
  id: string;
  row: Row;
  tags: string[];
}

const absorbedIn = (match: ChangeView | undefined) => match?.before.absorbed as AbsorbedTransaction | undefined;

function bringBackAbsorbed(service: PlenifyService, absorbed: AbsorbedTransaction) {
  service.store.setRow(Tables.transactions, absorbed.id, absorbed.row);
  setCategories(service, absorbed.id, absorbed.tags);
  return absorbed.id;
}

function transactionOfOwnRecord(service: PlenifyService, recordId: string, from: Row, now: number) {
  const record = service.store.getRow(Tables.sourceRecords, recordId);
  const amount = Number(record.amount);
  const transactionId = v4();
  service.addTransaction({
    id: transactionId,
    accountId: String(from.accountId ?? ""),
    sample: from.sample === true,
    date: localMidnight(recordDate(record)),
    description: String(record.description ?? ""),
    amount: Math.abs(amount),
    currency: String(record.currency || from.currency || DEFAULT_CURRENCY) as Currency,
    transactionType: amount < 0 ? TransactionType.EXPENSE : TransactionType.INCOME,
    tags: [],
    createdTs: now,
  });
  return transactionId;
}

function moveRecordToOwnTransaction(service: PlenifyService, recordId: string, action: ChangeAction, now: number) {
  const store = service.store;
  const record = store.getRow(Tables.sourceRecords, recordId);
  const transactionId = String(record.transaction ?? "");
  if (!transactionId || record.dismissed === true || !isDetachable(sourceRecordKindOf(record))) return undefined;
  if (liveRecordsOf(service, transactionId).length < 2) return undefined;
  let detachedId: string | undefined;
  store.transaction(() => {
    const match = lastMatchOf(service, transactionId, recordId);
    const before = precedenceFields(store.getRow(Tables.transactions, transactionId));
    const absorbed = absorbedIn(match);
    detachedId =
      absorbed && !store.hasRow(Tables.transactions, absorbed.id)
        ? bringBackAbsorbed(service, absorbed)
        : transactionOfOwnRecord(service, recordId, store.getRow(Tables.transactions, transactionId), now);
    store.setCell(Tables.sourceRecords, recordId, "transaction", detachedId);
    restoreValuesBeforeMatch(service, transactionId, match);
    if (match?.automatic) store.delCell(Tables.transactions, transactionId, "matchedAutomatically");
    const change = { automatic: false, record: recordId, chosen: detachedId, before };
    writeChange(service, transactionId, action, { ...change, after: precedenceFields(store.getRow(Tables.transactions, transactionId)) }, now);
    writeChange(service, detachedId, action, { ...change, before: {}, after: precedenceFields(store.getRow(Tables.transactions, detachedId)) }, now);
    service.updateLastUpdated();
  });
  return detachedId;
}

export const detachRecord = (service: PlenifyService, recordId: string, now = Date.now()) =>
  moveRecordToOwnTransaction(service, recordId, "detach", now);

export function undoMatch(service: PlenifyService, transactionId: string, now = Date.now()) {
  if (service.store.getCell(Tables.transactions, transactionId, "matchedAutomatically") !== true) return undefined;
  const automaticMatch = changesOf(service, transactionId)
    .filter((change) => change.action === "match" && change.automatic)
    .find((change) => service.store.getCell(Tables.sourceRecords, change.record, "transaction") === transactionId);
  if (!automaticMatch) return undefined;
  return moveRecordToOwnTransaction(service, automaticMatch.record, "undoMatch", now);
}

export function matchNewRecord(service: PlenifyService, recordId: string): MatchResult {
  const candidates = candidatesFor(service, incomingRecordOf(service, recordId));
  const ids = candidates.map((candidate) => candidate.transactionId);
  if (candidates.length === 0) return { outcome: "new", candidates: [] };
  if (candidates.length > 1 || candidates[0].typedByHand) return { outcome: "toReview", candidates: ids };
  joinRecord(service, recordId, ids[0], { automatic: true, candidates: ids });
  return { outcome: "joined", transactionId: ids[0], candidates: ids };
}

const isOnlyRecordOfKind = (records: Row[], kind: SourceRecordKind) =>
  records.length > 0 && records.every((record) => sourceRecordKindOf(record) === kind);

const kindsOf = (service: PlenifyService, transactionId: string) =>
  liveRecordsOf(service, transactionId).map(([, record]) => record);

const valuesKeptOnMerge = (service: PlenifyService, transactionId: string) => {
  const row = service.store.getRow(Tables.transactions, transactionId);
  return {
    date: row.date,
    description: row.description,
    notes: row.notes ?? "",
    transactionType: row.transactionType,
    tags: categoriesOf(service, transactionId),
  };
};

function absorbLegacyTransaction(
  service: PlenifyService,
  survivorId: string,
  legacyId: string,
  candidates: string[],
  now: number
) {
  const store = service.store;
  const legacy = store.getRow(Tables.transactions, legacyId);
  const legacyCategories = categoriesOf(service, legacyId);
  const before = { ...valuesKeptOnMerge(service, survivorId), absorbed: { id: legacyId, row: legacy, tags: legacyCategories } };
  const legacyHasOwnCategories = legacyCategories.some((category) => category !== service.defaultCategoryId);
  if (legacy.notes) store.setCell(Tables.transactions, survivorId, "notes", String(legacy.notes));
  if (legacy.transactionType) store.setCell(Tables.transactions, survivorId, "transactionType", String(legacy.transactionType));
  if (legacyHasOwnCategories) setCategories(service, survivorId, legacyCategories);
  const legacyRecordIds = liveRecordsOf(service, legacyId).map(([id]) => id);
  for (const recordId of legacyRecordIds) store.setCell(Tables.sourceRecords, recordId, "transaction", survivorId);
  store.delRow(Tables.transactions, legacyId);
  service.deleteTransactionCategories(legacyId);
  store.setCell(Tables.transactions, survivorId, "matchedAutomatically", true);
  writeChange(
    service,
    survivorId,
    "match",
    {
      automatic: true,
      record: legacyRecordIds[0],
      candidates,
      chosen: legacyId,
      before,
      after: valuesKeptOnMerge(service, survivorId),
    },
    now
  );
}

export function matchEarlierBankRecords(service: PlenifyService, now = Date.now()) {
  const store = service.store;
  if (store.getValue("earlierBankRecordsMatched") === true) return 0;
  let merged = 0;
  store.transaction(() => {
    for (const [recordId, record] of Object.entries(store.getTable(Tables.sourceRecords))) {
      if (sourceRecordKindOf(record) !== SourceRecordKind.BANK || record.dismissed === true || !record.transaction) continue;
      const survivorId = String(record.transaction);
      if (!isOnlyRecordOfKind(kindsOf(service, survivorId), SourceRecordKind.BANK)) continue;
      const candidates = candidatesFor(service, incomingRecordOf(service, recordId)).filter(
        (candidate) => candidate.transactionId !== survivorId
      );
      if (candidates.length !== 1) continue;
      const legacyId = candidates[0].transactionId;
      if (!isOnlyRecordOfKind(kindsOf(service, legacyId), SourceRecordKind.LEGACY)) continue;
      absorbLegacyTransaction(service, survivorId, legacyId, [legacyId], now);
      merged++;
    }
    store.setValue("earlierBankRecordsMatched", true);
    if (merged) service.updateLastUpdated();
  });
  return merged;
}

export interface FileRowToMatch {
  date: Date;
  amount: number;
  description: string;
}

export type CandidateTransaction = Transaction & { typedByHand: boolean };

export function candidatesForFileRow(
  service: PlenifyService,
  accountId: string,
  row: FileRowToMatch
): CandidateTransaction[] {
  if (!Number.isFinite(row.date.getTime()) || !Number.isFinite(row.amount)) return [];
  const sources = service.store.getTable(Tables.sources);
  const sourceId =
    Object.keys(sources).find((id) => sourceKindOf(sources[id]) === SourceKind.FILE && sources[id].account === accountId) ?? "";
  const account = service.store.getRow(Tables.accounts, accountId);
  const candidates = candidatesFor(service, {
    kind: SourceRecordKind.FILE,
    sourceId,
    accountId,
    sample: account.sample === true,
    date: isoDate(row.date),
    amount: row.amount,
    currency: String(account.currency || DEFAULT_CURRENCY),
    description: row.description,
  });
  return candidates.flatMap(({ transactionId, typedByHand }) => {
    const transaction = service.getTransaction(transactionId);
    return transaction ? [{ ...transaction, typedByHand }] : [];
  });
}

export function releaseJoinedRecord(service: PlenifyService, recordId: string, now = Date.now()) {
  const store = service.store;
  const transactionId = String(store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");
  if (!transactionId) return;
  const match = lastMatchOf(service, transactionId, recordId);
  if (!match) return;
  store.transaction(() => {
    const before = valuesKeptOnMerge(service, transactionId);
    restoreValuesBeforeMatch(service, transactionId, match);
    if (match.automatic) store.delCell(Tables.transactions, transactionId, "matchedAutomatically");
    writeChange(
      service,
      transactionId,
      "undoMatch",
      { automatic: false, record: recordId, before, after: valuesKeptOnMerge(service, transactionId) },
      now
    );
  });
}
