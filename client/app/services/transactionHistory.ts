import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { DEFAULT_CURRENCY } from "../models/currencies";
import { isTransactionMark, isTransactionType, NO_MARK } from "../models/transaction";
import { absorbedIn, ACCEPTED_LINK, Change, ChangeAction, changesWithAbsorbed, transactionsOfSameAction } from "./changeHistory";
import { followedTransactionOf, mirrorLostBy, standingLinkIds } from "./linkedTransactions";
import { canUndoMatch, undoMatchOfRecord } from "./matcher";
import { differentMovementsDecisionOf, revertDifferentMovements } from "./matchesToReview";
import { isFiniteNumber, isStoredDate } from "./storedTransactions";
import { fieldsChangedBetween, TransactionField, transactionValuesOf } from "./transactionValues";
import { editTransactionByUser, isFixedByARecord } from "./userEdits";
import { partsOf } from "./parts";
import { changesWhatAReimbursementHolds, reimbursementsOf, wouldUndoAReimbursement } from "./reimbursements";

export interface FieldChange {
  field: TransactionField;
  from: unknown;
  to: unknown;
  restorable: boolean;
}

export interface JoinedTransaction {
  id: string;
  description: string;
  notesNotCarriedOver: string;
}

export interface HistoryEntry {
  change: Change;
  fromJoined: boolean;
  fields: FieldChange[];
  currency: { from: string; to: string };
  otherIds: string[];
  joined?: JoinedTransaction;
  undoable: boolean;
  reimbursementId?: string;
  acceptedLinkId?: string;
}

function joinedBy(change: Change): JoinedTransaction | undefined {
  const absorbed = absorbedIn(change);
  if (!absorbed) return undefined;
  const notes = String(absorbed.row.notes ?? "").trim();
  return {
    id: absorbed.id,
    description: String(absorbed.row.description ?? ""),
    notesNotCarriedOver: notes === String(change.after.notes ?? "").trim() ? "" : notes,
  };
}

const NAMES_ITS_OTHER: ChangeAction[] = ["link", "unlink", "mirror", "reimburse", "undoReimbursement", "notATransfer"];

function otherIdsOf(service: PlenifyService, change: Change) {
  if (NAMES_ITS_OTHER.includes(change.action)) return [change.chosen];
  if (change.action === "differentMovements" || change.action === "undoDifferentMovements") return change.candidates;
  const others = transactionsOfSameAction(service, change);
  return others.length || !change.chosen || change.chosen === change.transaction ? others : [change.chosen];
}

const isUndoable = (service: PlenifyService, transactionId: string, change: Change) =>
  change.transaction === transactionId &&
  (canUndoMatch(service, change) || differentMovementsDecisionOf(service, transactionId)?.id === change.id);

function canHold(service: PlenifyService, field: TransactionField, value: unknown) {
  switch (field) {
    case "amount":
      return isFiniteNumber(value);
    case "date":
      return isStoredDate(value);
    case "description":
    case "notes":
      return true;
    case "tags":
      return (
        Array.isArray(value) && value.length > 0 && value.every((id) => service.store.hasRow(Tables.categories, String(id)))
      );
    case "accountId":
      return service.store.hasRow(Tables.accounts, String(value));
    case "transactionType":
      return isTransactionType(value);
    case "mark":
      return value === NO_MARK || isTransactionMark(value);
    case "currency":
    case "split":
      return false;
  }
}

const FIELDS_A_SPLIT_DECIDES: TransactionField[] = ["amount", "tags", "mark"];

function canRestore(service: PlenifyService, transactionId: string, field: TransactionField, value: unknown) {
  if (followedTransactionOf(service, transactionId)) return false;
  if (!canHold(service, field, value)) return false;
  if (mirrorLostBy(service, { id: transactionId, [field]: value })) return false;
  if (changesWhatAReimbursementHolds(service, { id: transactionId, [field]: value })) return false;
  if (field === "accountId" && wouldUndoAReimbursement(service, { id: transactionId, accountId: String(value) })) {
    return false;
  }
  if (partsOf(service, transactionId).length && FIELDS_A_SPLIT_DECIDES.includes(field)) return false;
  return !isFixedByARecord(service, transactionId, [field]);
}

export function historyOf(service: PlenifyService, transactionId: string): HistoryEntry[] {
  const current = transactionValuesOf(service, transactionId);
  const toUndo = new Set(reimbursementsOf(service, transactionId).map((reimbursement) => reimbursement.id));
  const offeredOnce = (change: Change) => {
    const linkId = change.action === "reimburse" ? String(change.after.reimbursement ?? "") : "";
    return toUndo.delete(linkId) ? linkId : undefined;
  };
  let currency = String(current.currency || DEFAULT_CURRENCY);
  const accepted = standingLinkIds(service);
  const acceptanceOfferedOnce = (change: Change) => {
    const linkId = String(change.after[ACCEPTED_LINK] ?? "");
    return accepted.delete(linkId) ? linkId : undefined;
  };
  return changesWithAbsorbed(service, transactionId)
    .reverse()
    .map((change) => {
      const currencyAfter = currency;
      if (change.before.currency) currency = String(change.before.currency);
      const isOwnEdit = change.action === "edit" && !change.automatic && change.transaction === transactionId;
      return {
        change,
        fromJoined: change.transaction !== transactionId,
        fields: fieldsChangedBetween(change.before, change.after).map((field) => ({
          field,
          from: change.before[field],
          to: change.after[field],
          restorable:
            isOwnEdit &&
            canRestore(service, transactionId, field, change.before[field]) &&
            fieldsChangedBetween({ [field]: change.before[field] }, current).length > 0,
        })),
        currency: { from: currency, to: currencyAfter },
        otherIds: otherIdsOf(service, change),
        joined: joinedBy(change),
        undoable: isUndoable(service, transactionId, change),
        reimbursementId: offeredOnce(change),
        acceptedLinkId: acceptanceOfferedOnce(change),
      };
    });
}

export function undoChange(service: PlenifyService, change: Change) {
  if (change.action === "match") return undoMatchOfRecord(service, change.record);
  revertDifferentMovements(service, change.transaction);
}

export const restoreValue = (service: PlenifyService, transactionId: string, { field, from }: FieldChange) =>
  editTransactionByUser(service, { id: transactionId, [field]: field === "date" ? new Date(Number(from)) : from });
