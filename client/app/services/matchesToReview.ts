import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { SourceRecordKind, sourceRecordKindOf } from "../models/sources";
import { Transaction } from "../models/transaction";
import {
  candidatesFor,
  CandidateTransaction,
  differentMovementsPairId,
  joinRecord,
} from "./matcher";
import { incomingRecordOf } from "./sourceRecords";
import { flagPossibleGapOrDuplicate } from "./coverage";
import { Change, changesOf, writeChange } from "./changeHistory";

export interface MatchReview {
  transaction: Transaction;
  recordId: string;
  sourceKind: SourceRecordKind;
  candidates: CandidateTransaction[];
}

export function markPossibleMatch(service: PlenifyService, transactionId: string) {
  service.store.setCell(Tables.transactions, transactionId, "possibleMatch", true);
}

export function clearPossibleMatch(service: PlenifyService, transactionId: string) {
  service.store.delCell(Tables.transactions, transactionId, "possibleMatch");
}

export const matchesToReview = (service: PlenifyService) =>
  Object.entries(service.store.getTable(Tables.transactions))
    .filter(([, transaction]) => transaction.possibleMatch === true)
    .map(([transactionId]) => transactionId);

function recordUnderReviewOf(service: PlenifyService, transactionId: string) {
  return Object.entries(service.store.getTable(Tables.sourceRecords)).find(
    ([, record]) =>
      record.transaction === transactionId &&
      record.dismissed !== true &&
      sourceRecordKindOf(record) !== SourceRecordKind.MANUAL
  )?.[0];
}

export function reviewOf(service: PlenifyService, transactionId: string): MatchReview | undefined {
  const transaction = service.getTransaction(transactionId);
  const recordId = recordUnderReviewOf(service, transactionId);
  if (!transaction || !recordId) return undefined;
  const candidates = candidatesFor(service, incomingRecordOf(service, recordId)).flatMap(({ transactionId: id, typedByHand }) => {
    const candidate = service.getTransaction(id);
    return candidate ? [{ ...candidate, typedByHand }] : [];
  });
  return {
    transaction,
    recordId,
    sourceKind: sourceRecordKindOf(service.store.getRow(Tables.sourceRecords, recordId)),
    candidates,
  };
}

export interface UserDecision {
  secondsToDecide?: number;
  now?: number;
}

export function joinCandidate(
  service: PlenifyService,
  transactionId: string,
  candidateId: string,
  { secondsToDecide, now = Date.now() }: UserDecision = {}
) {
  const review = reviewOf(service, transactionId);
  const candidates = review?.candidates.map((candidate) => candidate.id ?? "") ?? [];
  if (!review || !candidates.includes(candidateId)) return false;
  joinRecord(
    service,
    review.recordId,
    candidateId,
    { automatic: false, candidates, secondsToDecide, absorbing: transactionId },
    now
  );
  return true;
}

export function markDifferentMovements(
  service: PlenifyService,
  transactionId: string,
  { secondsToDecide, now = Date.now() }: UserDecision = {}
) {
  const review = reviewOf(service, transactionId);
  if (!review) return;
  const store = service.store;
  const candidates = review.candidates.map((candidate) => candidate.id ?? "");
  store.transaction(() => {
    for (const candidateId of candidates) {
      store.setRow(Tables.differentMovements, differentMovementsPairId(review.recordId, candidateId), {
        record: review.recordId,
        transaction: candidateId,
        ts: now,
      });
    }
    clearPossibleMatch(service, transactionId);
    flagPossibleGapOrDuplicate(service, transactionId);
    writeChange(
      service,
      transactionId,
      "differentMovements",
      { automatic: false, record: review.recordId, candidates, secondsToDecide },
      now
    );
    service.updateLastUpdated();
  });
}

const standingPairsOf = (service: PlenifyService, decision: Change) =>
  decision.candidates
    .map((candidateId) => differentMovementsPairId(decision.record, candidateId))
    .filter((pairId) => service.store.hasRow(Tables.differentMovements, pairId));

export const differentMovementsDecisionOf = (service: PlenifyService, transactionId: string) =>
  changesOf(service, transactionId)
    .filter((change) => change.action === "differentMovements" && standingPairsOf(service, change).length > 0)
    .pop();

export function revertDifferentMovements(service: PlenifyService, transactionId: string, now = Date.now()) {
  const decision = differentMovementsDecisionOf(service, transactionId);
  if (!decision) return;
  const store = service.store;
  store.transaction(() => {
    for (const pairId of standingPairsOf(service, decision)) store.delRow(Tables.differentMovements, pairId);
    if (reviewOf(service, transactionId)?.candidates.length) markPossibleMatch(service, transactionId);
    flagPossibleGapOrDuplicate(service, transactionId);
    writeChange(
      service,
      transactionId,
      "undoDifferentMovements",
      { automatic: false, record: decision.record, candidates: decision.candidates },
      now
    );
    service.updateLastUpdated();
  });
}

export function keptAsDifferentMovements(service: PlenifyService) {
  const store = service.store;
  const waitingIds = new Set(
    Object.values(store.getTable(Tables.differentMovements)).map((pair) =>
      String(store.getCell(Tables.sourceRecords, String(pair.record), "transaction") ?? "")
    )
  );
  return [...waitingIds].filter((transactionId) => transactionId && differentMovementsDecisionOf(service, transactionId));
}
