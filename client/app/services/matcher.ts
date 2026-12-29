import dayjs from "dayjs";
import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { cents, signedAmount, Transaction, transactionTypeOf } from "../models/transaction";
import { currency as Currency, DEFAULT_CURRENCY } from "../models/currencies";
import { SourceKind, sourceKindOf, SourceRecordKind, sourceRecordKindOf } from "../models/sources";
import {
  fileRecordIdOf,
  IncomingRecord,
  incomingRecordOf,
  isoDate,
  liveRecordsOf,
  localMidnight,
  recordDate,
} from "./sourceRecords";
import { clearPossibleGapOrDuplicate, flagPossibleGapOrDuplicate } from "./coverage";
import { editedFieldsOf } from "./userEdits";
import { categoriesOf, fieldsChangedBetween, transactionValuesOf, TransactionValues } from "./transactionValues";
import { ChangeStamp, giveBackLinks, handOverLinks, settleLinks } from "./linkedTransactions";
import { AbsorbedTransaction, absorbedIn, asOneAction, Change, ChangeAction, changesOf, writeChange } from "./changeHistory";

export { changesOf } from "./changeHistory";

export interface Candidate {
  transactionId: string;
  typedByHand: boolean;
}

export type MatchResult =
  | { outcome: "joined"; transactionId: string; candidates: string[] }
  | { outcome: "toReview"; candidates: string[] }
  | { outcome: "new"; candidates: string[] };

export interface Decision {
  automatic: boolean;
  candidates: string[];
  secondsToDecide?: number;
  absorbing?: string;
}

const liveRecordKindsOf = (service: PlenifyService, transactionId: string) =>
  liveRecordsOf(service, transactionId).map(([, record]) => sourceRecordKindOf(record));

const allOfKind = (kinds: SourceRecordKind[], kind: SourceRecordKind) =>
  kinds.length > 0 && kinds.every((each) => each === kind);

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

export const differentMovementsPairId = (recordId: string, transactionId: string) => `${recordId}|${transactionId}`;

const saidToBeDifferent = (service: PlenifyService, incoming: IncomingRecord, transactionId: string) =>
  !!incoming.recordId &&
  service.store.hasRow(Tables.differentMovements, differentMovementsPairId(incoming.recordId, transactionId));

export function candidatesFor(service: PlenifyService, incoming: IncomingRecord): Candidate[] {
  const ranked: (Candidate & { similarity: number; dayDistance: number })[] = [];
  for (const [transactionId, transaction] of Object.entries(service.store.getTable(Tables.transactions))) {
    if (transaction.accountId !== incoming.accountId) continue;
    if (saidToBeDifferent(service, incoming, transactionId)) continue;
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

function setCategories(service: PlenifyService, transactionId: string, categories: string[]) {
  service.deleteTransactionCategories(transactionId);
  for (const category of categories) {
    service.store.setRow(Tables.transactionCategories, v4(), { transaction: transactionId, category });
  }
}

const RESTORABLE_FIELDS = ["date", "description", "notes", "transactionType"] as const;

function restorableValuesOf(service: PlenifyService, transactionId: string): Record<string, unknown> {
  const values = transactionValuesOf(service, transactionId);
  return Object.fromEntries([...RESTORABLE_FIELDS, "tags"].map((field) => [field, values[field]]));
}

const DATE_RANK: Record<SourceRecordKind, number> = {
  [SourceRecordKind.BANK]: 3,
  [SourceRecordKind.FILE]: 2,
  [SourceRecordKind.LEGACY]: 1,
  [SourceRecordKind.MANUAL]: 1,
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

function dropManualRecordsOf(service: PlenifyService, transactionId: string) {
  for (const [recordId, record] of liveRecordsOf(service, transactionId)) {
    if (sourceRecordKindOf(record) === SourceRecordKind.MANUAL) service.store.delRow(Tables.sourceRecords, recordId);
  }
}

export const standingAutomaticMatches = (service: PlenifyService, transactionId: string) =>
  changesOf(service, transactionId).filter(
    (change) =>
      change.action === "match" &&
      change.automatic &&
      service.store.getCell(Tables.sourceRecords, change.record, "transaction") === transactionId
  );

function refreshMatchedAutomatically(service: PlenifyService, transactionId: string) {
  if (standingAutomaticMatches(service, transactionId).length) {
    service.store.setCell(Tables.transactions, transactionId, "matchedAutomatically", true);
  } else {
    service.store.delCell(Tables.transactions, transactionId, "matchedAutomatically");
  }
}

function snapshotOfAbsorbed(service: PlenifyService, transactionId: string): AbsorbedTransaction {
  const row = service.store.getRow(Tables.transactions, transactionId);
  delete row.possibleMatch;
  return { id: transactionId, row, tags: categoriesOf(service, transactionId) };
}

const hasOwnCategories = (service: PlenifyService, categories: string[]) =>
  categories.some((category) => category !== service.defaultCategoryId);

function takeLinksOf(service: PlenifyService, absorbed: AbsorbedTransaction, survivorId: string, stamp: ChangeStamp) {
  const { links, values } = handOverLinks(service, absorbed.id, survivorId, stamp);
  absorbed.links = links;
  return values;
}

function markBeforeMatch(service: PlenifyService, transactionId: string, match: Change) {
  const locked = editedFieldsOf(service, transactionId).includes("mark");
  const current = service.store.getCell(Tables.transactions, transactionId, "mark");
  if (match.before.mark === undefined || locked || current !== match.after.mark) return;
  if (match.before.mark) service.store.setCell(Tables.transactions, transactionId, "mark", String(match.before.mark));
  else service.store.delCell(Tables.transactions, transactionId, "mark");
}

function changedByLinks(before: TransactionValues, after: TransactionValues) {
  const changed = fieldsChangedBetween(before, after).filter((field) => field === "mark" || field === "split");
  const only = (values: TransactionValues) => Object.fromEntries(changed.map((field) => [field, values[field]]));
  return { before: only(before), after: only(after) };
}

function dropAbsorbed(service: PlenifyService, absorbed: AbsorbedTransaction) {
  service.store.delRow(Tables.transactions, absorbed.id);
  service.deleteTransactionCategories(absorbed.id);
}

export function joinRecord(
  service: PlenifyService,
  recordId: string,
  transactionId: string,
  decision: Decision,
  now = Date.now()
) {
  const store = service.store;
  store.transaction(() => {
    const absorbed = decision.absorbing ? snapshotOfAbsorbed(service, decision.absorbing) : undefined;
    const before = { ...restorableValuesOf(service, transactionId), ...(absorbed ? { absorbed } : {}) };
    store.setCell(Tables.sourceRecords, recordId, "transaction", transactionId);
    takeValuesOfJoiningRecord(service, recordId, transactionId);
    dropManualRecordsOf(service, transactionId);
    const stamp = { now, automatic: decision.automatic };
    asOneAction(service, () => {
      const taken = absorbed ? takeLinksOf(service, absorbed, transactionId, stamp) : { before: {}, after: {} };
      if (absorbed) dropAbsorbed(service, absorbed);
      writeChange(
        service,
        transactionId,
        "match",
        {
          automatic: decision.automatic,
          record: recordId,
          candidates: decision.candidates,
          chosen: transactionId,
          secondsToDecide: decision.secondsToDecide,
          before: { ...before, ...taken.before },
          after: { ...restorableValuesOf(service, transactionId), ...taken.after },
        },
        now
      );
      settleLinks(service, [transactionId], stamp);
    });
    refreshMatchedAutomatically(service, transactionId);
    clearPossibleGapOrDuplicate(service, transactionId);
    service.updateLastUpdated();
  });
}

const lastMatchOf = (service: PlenifyService, transactionId: string, recordId: string) =>
  changesOf(service, transactionId)
    .filter((change) => change.action === "match" && change.record === recordId)
    .pop();

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function restoreValuesBeforeMatch(service: PlenifyService, transactionId: string, match: Change | undefined) {
  if (!match) return;
  const locked = new Set<string>(editedFieldsOf(service, transactionId));
  const current = restorableValuesOf(service, transactionId);
  for (const field of RESTORABLE_FIELDS) {
    if (locked.has(field) || match.before[field] === undefined || !sameValue(current[field], match.after[field])) continue;
    service.store.setCell(Tables.transactions, transactionId, field, match.before[field] as string | number);
  }
  const categoriesBefore = match.before.tags;
  if (Array.isArray(categoriesBefore) && !locked.has("tags") && sameValue(current.tags, match.after.tags)) {
    setCategories(service, transactionId, categoriesBefore.map(String));
  }
}

function bringBackAbsorbed(service: PlenifyService, absorbed: AbsorbedTransaction) {
  service.store.setRow(Tables.transactions, absorbed.id, absorbed.row);
  setCategories(service, absorbed.id, absorbed.tags);
  return absorbed.id;
}

export function transactionOfOwnRecord(service: PlenifyService, recordId: string, from: Row, now: number) {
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
    transactionType: transactionTypeOf(amount),
    tags: [],
    createdTs: now,
  });
  return transactionId;
}

function moveRecordToOwnTransaction(service: PlenifyService, recordId: string, action: ChangeAction, now: number) {
  const store = service.store;
  const record = store.getRow(Tables.sourceRecords, recordId);
  const transactionId = String(record.transaction ?? "");
  if (!transactionId || record.dismissed === true || sourceRecordKindOf(record) === SourceRecordKind.MANUAL) return undefined;
  if (liveRecordsOf(service, transactionId).length < 2) return undefined;
  let detachedId = "";
  store.transaction(() => {
    const match = lastMatchOf(service, transactionId, recordId);
    const before = restorableValuesOf(service, transactionId);
    const absorbed = absorbedIn(match);
    detachedId =
      absorbed && !store.hasRow(Tables.transactions, absorbed.id)
        ? bringBackAbsorbed(service, absorbed)
        : transactionOfOwnRecord(service, recordId, store.getRow(Tables.transactions, transactionId), now);
    store.setCell(Tables.sourceRecords, recordId, "transaction", detachedId);
    refreshMatchedAutomatically(service, transactionId);
    flagPossibleGapOrDuplicate(service, transactionId);
    flagPossibleGapOrDuplicate(service, detachedId);
    const change = { automatic: false, record: recordId, chosen: detachedId };
    asOneAction(service, () => {
      const linkedBefore = transactionValuesOf(service, transactionId);
      const returnsLinks = !!match && !!absorbed?.links && detachedId === absorbed.id;
      if (returnsLinks) giveBackLinks(service, absorbed.links!, transactionId, detachedId, { now });
      restoreValuesBeforeMatch(service, transactionId, match);
      if (returnsLinks) markBeforeMatch(service, transactionId, match);
      const linked = changedByLinks(linkedBefore, transactionValuesOf(service, transactionId));
      const survivor = {
        ...change,
        before: { ...before, ...linked.before },
        after: { ...restorableValuesOf(service, transactionId), ...linked.after },
      };
      writeChange(service, transactionId, action, survivor, now);
      writeChange(service, detachedId, action, { ...change, after: restorableValuesOf(service, detachedId) }, now);
      settleLinks(service, [transactionId, detachedId], { now });
    });
    service.updateLastUpdated();
  });
  return detachedId;
}

export const detachRecord = (service: PlenifyService, recordId: string, now = Date.now()) =>
  moveRecordToOwnTransaction(service, recordId, "detach", now);

export const undoMatchOfRecord = (service: PlenifyService, recordId: string, now = Date.now()) =>
  moveRecordToOwnTransaction(service, recordId, "undoMatch", now);

export function wouldStrandAutomaticMatch(service: PlenifyService, transactionId: string, recordId: string) {
  const others = liveRecordsOf(service, transactionId).filter(([id]) => id !== recordId);
  return (
    others.length === 1 && standingAutomaticMatches(service, transactionId).some((match) => match.record === others[0][0])
  );
}

function joinedOneTypedByHand(service: PlenifyService, match: Change) {
  const changes = changesOf(service, match.transaction);
  const joinedRecords = new Set(changes.filter((change) => change.action === "match").map((change) => change.record));
  const hasOwnRecord = liveRecordsOf(service, match.transaction).some(([recordId]) => !joinedRecords.has(recordId));
  const recordsHeld = new Set<string>();
  for (const change of changes) {
    if (change.id === match.id) break;
    if (change.action === "match") recordsHeld.add(change.record);
    if (change.action !== "undoMatch" && change.action !== "detach") continue;
    if (!joinedRecords.has(change.record)) return false;
    recordsHeld.delete(change.record);
  }
  return !hasOwnRecord && recordsHeld.size === 0;
}

export function canUndoMatch(service: PlenifyService, match: Change) {
  const { transaction: transactionId, record: recordId } = match;
  const live = liveRecordsOf(service, transactionId);
  return (
    match.action === "match" &&
    lastMatchOf(service, transactionId, recordId)?.id === match.id &&
    live.length > 1 &&
    live.some(([id]) => id === recordId) &&
    !wouldStrandAutomaticMatch(service, transactionId, recordId) &&
    !joinedOneTypedByHand(service, match)
  );
}

export function undoMatch(service: PlenifyService, transactionId: string, now = Date.now()) {
  const automaticMatch = standingAutomaticMatches(service, transactionId).pop();
  if (!automaticMatch) return undefined;
  return undoMatchOfRecord(service, automaticMatch.record, now);
}

export function releaseJoinedRecord(service: PlenifyService, recordId: string, now = Date.now()) {
  const store = service.store;
  const transactionId = String(store.getCell(Tables.sourceRecords, recordId, "transaction") ?? "");
  const match = transactionId ? lastMatchOf(service, transactionId, recordId) : undefined;
  if (!match) return;
  store.transaction(() => {
    const before = restorableValuesOf(service, transactionId);
    restoreValuesBeforeMatch(service, transactionId, match);
    store.setCell(Tables.sourceRecords, recordId, "transaction", "");
    refreshMatchedAutomatically(service, transactionId);
    flagPossibleGapOrDuplicate(service, transactionId);
    asOneAction(service, () => {
      writeChange(
        service,
        transactionId,
        "undoMatch",
        { automatic: false, record: recordId, before, after: restorableValuesOf(service, transactionId) },
        now
      );
      settleLinks(service, [transactionId], { now });
    });
  });
}

export function matchNewRecord(service: PlenifyService, recordId: string, now = Date.now()): MatchResult {
  const candidates = candidatesFor(service, incomingRecordOf(service, recordId));
  const ids = candidates.map((candidate) => candidate.transactionId);
  if (candidates.length === 0) return { outcome: "new", candidates: [] };
  if (candidates.length > 1 || candidates[0].typedByHand) return { outcome: "toReview", candidates: ids };
  joinRecord(service, recordId, ids[0], { automatic: true, candidates: ids }, now);
  return { outcome: "joined", transactionId: ids[0], candidates: ids };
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
  row: FileRowToMatch,
  rowIdentity?: string
): CandidateTransaction[] {
  if (!Number.isFinite(row.date.getTime()) || !Number.isFinite(row.amount)) return [];
  const sources = service.store.getTable(Tables.sources);
  const sourceId =
    Object.keys(sources).find((id) => sourceKindOf(sources[id]) === SourceKind.FILE && sources[id].account === accountId) ?? "";
  const account = service.store.getRow(Tables.accounts, accountId);
  const candidates = candidatesFor(service, {
    ...(sourceId && rowIdentity ? { recordId: fileRecordIdOf(sourceId, rowIdentity) } : {}),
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

function absorbLegacyTransaction(service: PlenifyService, survivorId: string, legacyId: string, now: number) {
  const store = service.store;
  const legacy = store.getRow(Tables.transactions, legacyId);
  const legacyCategories = categoriesOf(service, legacyId);
  const absorbed: AbsorbedTransaction = { id: legacyId, row: legacy, tags: legacyCategories };
  const before = { ...restorableValuesOf(service, survivorId), absorbed };
  const stamp = { now, automatic: true };
  if (legacy.notes) store.setCell(Tables.transactions, survivorId, "notes", String(legacy.notes));
  if (legacy.transactionType) store.setCell(Tables.transactions, survivorId, "transactionType", String(legacy.transactionType));
  if (hasOwnCategories(service, legacyCategories)) setCategories(service, survivorId, legacyCategories);
  const legacyRecordIds = liveRecordsOf(service, legacyId).map(([id]) => id);
  for (const recordId of legacyRecordIds) store.setCell(Tables.sourceRecords, recordId, "transaction", survivorId);
  asOneAction(service, () => {
    const taken = takeLinksOf(service, absorbed, survivorId, stamp);
    dropAbsorbed(service, absorbed);
    writeChange(
      service,
      survivorId,
      "match",
      {
        automatic: true,
        record: legacyRecordIds[0],
        candidates: [legacyId],
        chosen: legacyId,
        before: { ...before, ...taken.before },
        after: { ...restorableValuesOf(service, survivorId), ...taken.after },
      },
      now
    );
    settleLinks(service, [survivorId], stamp);
  });
  refreshMatchedAutomatically(service, survivorId);
}

function clearCutLegacyPairs(service: PlenifyService) {
  const legacyBySurvivor = new Map<string, string>();
  for (const [recordId, record] of Object.entries(service.store.getTable(Tables.sourceRecords))) {
    if (sourceRecordKindOf(record) !== SourceRecordKind.BANK || record.dismissed === true || !record.transaction) continue;
    const survivorId = String(record.transaction);
    if (!allOfKind(liveRecordKindsOf(service, survivorId), SourceRecordKind.BANK)) continue;
    const candidates = candidatesFor(service, incomingRecordOf(service, recordId));
    if (candidates.length !== 1) continue;
    const legacyId = candidates[0].transactionId;
    if (allOfKind(liveRecordKindsOf(service, legacyId), SourceRecordKind.LEGACY)) legacyBySurvivor.set(survivorId, legacyId);
  }
  const claims = new Map<string, number>();
  for (const legacyId of legacyBySurvivor.values()) claims.set(legacyId, (claims.get(legacyId) ?? 0) + 1);
  return [...legacyBySurvivor].filter(([, legacyId]) => claims.get(legacyId) === 1);
}

export function matchEarlierBankRecords(service: PlenifyService, now = Date.now()) {
  const store = service.store;
  if (store.getValue("earlierBankRecordsMatched") === true) return 0;
  let merged = 0;
  store.transaction(() => {
    for (const [survivorId, legacyId] of clearCutLegacyPairs(service)) {
      absorbLegacyTransaction(service, survivorId, legacyId, now);
      merged++;
    }
    store.setValue("earlierBankRecordsMatched", true);
    if (merged) service.updateLastUpdated();
  });
  return merged;
}
