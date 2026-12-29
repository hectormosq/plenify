import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { AccountView, listAccounts } from "./accounts";
import {
  ACCEPTED_LINK,
  asOneAction,
  ChangeAction,
  UNDONE_LINK,
  wasAcceptanceUndone,
  writeChange,
} from "./changeHistory";
import { addManualTransaction, liveRecordsOf } from "./sourceRecords";
import { fieldsChangedBetween, transactionValuesOf } from "./transactionValues";
import { editedFieldsOf } from "./userEdits";
import { partsOf } from "./parts";
import { isFiniteNumber, isStoredDate } from "./storedTransactions";
import { comesFromASource, SourceKind, sourceKindOf, sourceRecordKindOf } from "../models/sources";
import {
  cents,
  isTransactionType,
  Transaction,
  TransactionChanges,
  TransactionMark,
  TransactionType,
} from "../models/transaction";
import { descriptionSimilarity } from "./matcher";
import {
  giveBackReimbursements,
  handOverReimbursements,
  isReimbursementLinked,
  isReimbursementRow,
  ChangedByAMatch,
  removeReimbursementsOf,
  settleReimbursements,
} from "./reimbursements";

const TRANSFER_LINK = "transfer";

type End = "from" | "to";

interface TransferLink {
  id: string;
  from: string;
  to: string;
  mirror: End | "";
  fromMarked: boolean;
  toMarked: boolean;
}

const linksOf = (service: PlenifyService): TransferLink[] =>
  Object.entries(service.store.getTable(Tables.links))
    .filter(([, row]) => row.kind === TRANSFER_LINK)
    .map(([id, row]) => ({
      id,
      from: String(row.fromTransaction ?? ""),
      to: String(row.toTransaction ?? ""),
      mirror: String(row.mirror ?? "") as TransferLink["mirror"],
      fromMarked: row.fromMarked === true,
      toMarked: row.toMarked === true,
    }));

const joinsTwoTransactions = (service: PlenifyService, { from, to }: TransferLink) =>
  service.store.hasRow(Tables.transactions, from) && service.store.hasRow(Tables.transactions, to);

const linkOf = (service: PlenifyService, transactionId: string) =>
  linksOf(service).find(
    (link) => (link.from === transactionId || link.to === transactionId) && joinsTwoTransactions(service, link)
  );

const otherEndOf = ({ from, to }: TransferLink, transactionId: string) => (from === transactionId ? to : from);

export function otherSideOf(service: PlenifyService, transactionId: string) {
  const link = linkOf(service, transactionId);
  return link && otherEndOf(link, transactionId);
}

const isFollowing = (service: PlenifyService, link: TransferLink, transactionId: string) =>
  !!link.mirror &&
  link[link.mirror] === transactionId &&
  !liveRecordsOf(service, transactionId).some(([, record]) => comesFromASource(sourceRecordKindOf(record)));

export function followedTransactionOf(service: PlenifyService, transactionId: string) {
  const link = linkOf(service, transactionId);
  return link && isFollowing(service, link, transactionId) ? otherEndOf(link, transactionId) : undefined;
}

export function mirrorOf(service: PlenifyService, transactionId: string) {
  const otherId = otherSideOf(service, transactionId);
  return otherId && followedTransactionOf(service, otherId) ? otherId : undefined;
}

export function mirrorLostBy(service: PlenifyService, { id, mark, accountId }: TransactionChanges) {
  const mirrorId = mirrorOf(service, id);
  if (!mirrorId) return;
  const losesTheMark = mark !== undefined && mark !== TransactionMark.TRANSFER;
  const joinsItsAccount = accountId === cellOf(service, mirrorId, "accountId");
  const newCurrency = accountId && service.store.getCell(Tables.accounts, accountId, "currency");
  const leavesItsCurrency = !!newCurrency && newCurrency !== cellOf(service, mirrorId, "currency");
  return losesTheMark || joinsItsAccount || leavesItsCurrency ? mirrorId : undefined;
}

const isKeptByHand = (service: PlenifyService, accountId: string) =>
  !Object.values(service.store.getTable(Tables.sources)).some(
    (source) => source.account === accountId && [SourceKind.BANK, SourceKind.FILE].includes(sourceKindOf(source))
  );

const isSample = (service: PlenifyService, transactionId: string) =>
  service.store.getCell(Tables.transactions, transactionId, "sample") === true;

const canHaveAnotherSide = (service: PlenifyService, transaction: Transaction) =>
  !!transaction.accountId &&
  service.store.hasRow(Tables.accounts, transaction.accountId) &&
  !transaction.split &&
  !linkOf(service, transaction.id!) &&
  !isReimbursementLinked(service, transaction.id!);

export function accountsToMirrorIn(service: PlenifyService, transactionId: string): AccountView[] {
  const origin = service.getTransaction(transactionId);
  if (!origin || !canHaveAnotherSide(service, origin)) return [];
  return listAccounts(service).filter(
    (account) =>
      account.id !== origin.accountId &&
      account.currency === origin.currency &&
      account.sample === isSample(service, transactionId) &&
      isKeptByHand(service, account.id)
  );
}

const oppositeOf = (type: TransactionType) =>
  type === TransactionType.EXPENSE ? TransactionType.INCOME : TransactionType.EXPENSE;

export function markAsTransfer(service: PlenifyService, transactionId: string) {
  const mark = String(service.store.getCell(Tables.transactions, transactionId, "mark") ?? "");
  if (mark === TransactionMark.TRANSFER) return {};
  service.store.setCell(Tables.transactions, transactionId, "mark", TransactionMark.TRANSFER);
  return { before: { mark }, after: { mark: TransactionMark.TRANSFER } };
}

export interface MovedLink {
  id: string;
  row: Row;
  moved: boolean;
  changed?: ChangedByAMatch;
}

const endOf = (transactionId: string, row: Row): End => (row.fromTransaction === transactionId ? "from" : "to");

const takesALink = (service: PlenifyService, transactionId: string) => {
  const mark = cellOf(service, transactionId, "mark");
  const markedByUser = editedFieldsOf(service, transactionId).includes("mark");
  const countsForGood = mark ? mark !== TransactionMark.TRANSFER : markedByUser;
  return !countsForGood && !partsOf(service, transactionId).length && !linkOf(service, transactionId);
};

function moveLinks(service: PlenifyService, fromId: string, toId: string, stamp: ChangeStamp): MovedLink[] {
  return linksOf(service)
    .filter((link) => link.from === fromId || link.to === fromId)
    .map((link) => {
      const row = service.store.getRow(Tables.links, link.id);
      const otherId = otherEndOf(link, fromId);
      const moved = otherId !== toId && takesALink(service, toId);
      if (moved) {
        const end = endOf(fromId, row);
        const markedBefore = cellOf(service, toId, "mark") === TransactionMark.TRANSFER;
        service.store.setPartialRow(Tables.links, link.id, {
          [`${end}Transaction`]: toId,
          ...(markedBefore ? { [`${end}Marked`]: false } : {}),
          mirror: link.mirror === end ? "" : link.mirror,
        });
        recordLinkChange(service, "link", otherId, toId, {}, stamp);
      } else {
        service.store.delRow(Tables.links, link.id);
        if (otherId !== toId) recordLinkChange(service, "unlink", otherId, fromId, {}, stamp);
      }
      return { id: link.id, row, moved };
    });
}

export function handOverLinks(service: PlenifyService, fromId: string, toId: string, stamp: ChangeStamp) {
  const reimbursements = handOverReimbursements(service, fromId, toId, stamp);
  const transfers = moveLinks(service, fromId, toId, stamp);
  const marks = transfers.some((link) => link.moved) ? markAsTransfer(service, toId) : {};
  return {
    links: [...reimbursements.links, ...transfers],
    values: {
      before: { ...reimbursements.values.before, ...marks.before },
      after: { ...reimbursements.values.after, ...marks.after },
    },
  };
}

export function giveBackLinks(
  service: PlenifyService,
  links: MovedLink[],
  survivorId: string,
  absorbedId: string,
  stamp: ChangeStamp
) {
  const reimbursements = links.filter(({ row }) => isReimbursementRow(row));
  giveBackReimbursements(service, reimbursements, survivorId, absorbedId, stamp);
  for (const { id, row, moved } of links.filter(({ row }) => !isReimbursementRow(row))) {
    const end = endOf(absorbedId, row);
    const otherId = String(row[end === "from" ? "toTransaction" : "fromTransaction"] ?? "");
    const stillWithSurvivor = service.store.getCell(Tables.links, id, `${end}Transaction`) === survivorId;
    if (row[`${end}Marked`] === true && wasAcceptanceUndone(service, id)) {
      service.store.delCell(Tables.transactions, absorbedId, "mark");
      continue;
    }
    const stillWaiting = !linkOf(service, otherId) && cellOf(service, otherId, "mark") === TransactionMark.TRANSFER;
    if (!service.store.hasRow(Tables.transactions, otherId) || !(moved ? stillWithSurvivor : stillWaiting)) continue;
    service.store.setRow(Tables.links, id, row);
    recordLinkChange(service, "link", otherId, absorbedId, {}, stamp);
  }
}

type NewLink = Pick<TransferLink, "from" | "to" | "mirror">;

function writeLink(service: PlenifyService, ends: NewLink, marked: Partial<Record<`${End}Marked`, boolean>> = {}) {
  const id = v4();
  service.store.setRow(Tables.links, id, {
    kind: TRANSFER_LINK,
    fromTransaction: ends.from,
    toTransaction: ends.to,
    mirror: ends.mirror,
    ...marked,
  });
  return id;
}

const endsOf = (transaction: Transaction, otherId: string) =>
  transaction.transactionType === TransactionType.EXPENSE
    ? { from: transaction.id!, to: otherId }
    : { from: otherId, to: transaction.id! };

export interface ChangeStamp {
  now: number;
  automatic?: boolean;
}

function recordLinkChange(
  service: PlenifyService,
  action: ChangeAction,
  transactionId: string,
  otherId: string,
  values: { before?: Record<string, unknown>; after?: Record<string, unknown> },
  { now, automatic = false }: ChangeStamp
) {
  writeChange(service, transactionId, action, { automatic, chosen: otherId, ...values }, now);
}

function removeLink(service: PlenifyService, link: TransferLink, stamp: ChangeStamp) {
  service.store.delRow(Tables.links, link.id);
  for (const transactionId of [link.from, link.to]) {
    if (!service.store.hasRow(Tables.transactions, transactionId)) continue;
    recordLinkChange(service, "unlink", transactionId, otherEndOf(link, transactionId), {}, stamp);
  }
}

function follow(service: PlenifyService, originId: string, mirrorId: string, stamp: ChangeStamp) {
  const origin = service.store.getRow(Tables.transactions, originId);
  const before = transactionValuesOf(service, mirrorId);
  service.store.setPartialRow(Tables.transactions, mirrorId, {
    ...(isStoredDate(origin.date) ? { date: origin.date } : {}),
    ...(isFiniteNumber(origin.amount) ? { amount: origin.amount } : {}),
    ...(isTransactionType(origin.transactionType) ? { transactionType: oppositeOf(origin.transactionType) } : {}),
  });
  const after = transactionValuesOf(service, mirrorId);
  const changed = fieldsChangedBetween(before, after);
  if (!changed.length) return;
  const onlyChanged = (values: Record<string, unknown>) => Object.fromEntries(changed.map((field) => [field, values[field]]));
  const values = { before: onlyChanged(before), after: onlyChanged(after) };
  recordLinkChange(service, "edit", mirrorId, originId, values, stamp);
}

type SettledCell = "mark" | "accountId" | "transactionType" | "currency";

const cellOf = (service: PlenifyService, transactionId: string, cell: SettledCell) =>
  service.store.getCell(Tables.transactions, transactionId, cell);

function settle(service: PlenifyService, link: TransferLink, stamp: ChangeStamp) {
  const { from, to } = link;
  if ([from, to].some((id) => cellOf(service, id, "mark") !== TransactionMark.TRANSFER)) {
    return removeLink(service, link, stamp);
  }
  const followerId = link.mirror && isFollowing(service, link, link[link.mirror]) ? link[link.mirror] : undefined;
  if (followerId) follow(service, otherEndOf(link, followerId), followerId, stamp);
  const same = (cell: SettledCell) => cellOf(service, from, cell) === cellOf(service, to, cell);
  if (same("accountId") || same("transactionType") || !same("currency")) removeLink(service, link, stamp);
}

export function settleLinks(
  service: PlenifyService,
  transactionIds: string[],
  stamp: ChangeStamp = { now: Date.now() }
) {
  const touched = linksOf(service).filter(
    (link) => joinsTwoTransactions(service, link) && transactionIds.some((id) => link.from === id || link.to === id)
  );
  if (touched.length) asOneAction(service, () => touched.forEach((link) => settle(service, link, stamp)));
  settleReimbursements(service, transactionIds, stamp);
}

export function removeLinksOf(service: PlenifyService, deletedIds: ReadonlySet<string>, now: number) {
  removeReimbursementsOf(service, deletedIds, now);
  for (const link of linksOf(service)) {
    if (deletedIds.has(link.from) || deletedIds.has(link.to)) removeLink(service, link, { now });
  }
}

export function unlinkTransfer(service: PlenifyService, transactionId: string, now = Date.now()) {
  const link = linkOf(service, transactionId);
  if (!link) return;
  service.store.transaction(() =>
    asOneAction(service, () => {
      removeLink(service, link, { now });
      service.updateLastUpdated();
    })
  );
}

export function withMirrorDeleted(service: PlenifyService, originId: string, act: () => void) {
  const mirrorId = mirrorOf(service, originId);
  service.store.transaction(() =>
    asOneAction(service, () => {
      act();
      if (mirrorId) service.deleteTransaction(mirrorId);
    })
  );
}

export function createMirror(service: PlenifyService, transactionId: string, accountId: string, now = Date.now()) {
  const origin = service.getTransaction(transactionId);
  if (!origin || !accountsToMirrorIn(service, transactionId).some((account) => account.id === accountId)) return;
  let mirrorId = "";
  service.store.transaction(() => {
    mirrorId = addManualTransaction(service, {
      accountId,
      sample: isSample(service, transactionId),
      date: origin.date,
      description: origin.description,
      amount: origin.amount,
      currency: origin.currency,
      transactionType: oppositeOf(origin.transactionType),
      tags: [],
      mark: TransactionMark.TRANSFER,
      createdTs: now,
    });
    const ends = endsOf(origin, mirrorId);
    writeLink(service, { ...ends, mirror: ends.to === mirrorId ? "to" : "from" });
    recordLinkChange(service, "mirror", transactionId, mirrorId, markAsTransfer(service, transactionId), { now });
    service.updateLastUpdated();
  });
  return mirrorId;
}

export const canBeTheOtherSide = (service: PlenifyService, one: Transaction, other: Transaction) =>
  canHaveAnotherSide(service, one) &&
  canHaveAnotherSide(service, other) &&
  one.accountId !== other.accountId &&
  one.transactionType !== other.transactionType &&
  isTransactionType(other.transactionType) &&
  isTransactionType(one.transactionType) &&
  cents(one.amount) === cents(other.amount) &&
  one.currency === other.currency &&
  isSample(service, one.id!) === isSample(service, other.id!);

export function otherSideCandidates(service: PlenifyService, transactionId: string): Transaction[] {
  const transaction = service.getTransaction(transactionId);
  if (!transaction) return [];
  const daysAway = (other: Transaction) => Math.abs(other.date.getTime() - transaction.date.getTime()) || 0;
  return service
    .getTransactionByProps({} as Transaction)
    .ALL.filter((other) => canBeTheOtherSide(service, transaction, other))
    .sort(
      (a, b) =>
        daysAway(a) - daysAway(b) ||
        descriptionSimilarity(transaction.description, b.description) -
          descriptionSimilarity(transaction.description, a.description)
    );
}

export function linkTransfer(
  service: PlenifyService,
  transactionId: string,
  otherId: string,
  { now = Date.now(), asSuggested = false } = {}
) {
  const transaction = service.getTransaction(transactionId);
  const other = service.getTransaction(otherId);
  if (!transaction || !other || !canBeTheOtherSide(service, transaction, other)) return false;
  const ends = endsOf(transaction, otherId);
  const isUnmarked = (id: string) => cellOf(service, id, "mark") !== TransactionMark.TRANSFER;
  const marked = asSuggested ? { fromMarked: isUnmarked(ends.from), toMarked: isUnmarked(ends.to) } : {};
  service.store.transaction(() =>
    asOneAction(service, () => {
      const linkId = writeLink(service, { ...ends, mirror: "" }, marked);
      for (const [id, anotherId] of [[transactionId, otherId], [otherId, transactionId]] as const) {
        const { before, after } = markAsTransfer(service, id);
        const values = asSuggested ? { before, after: { ...after, [ACCEPTED_LINK]: linkId } } : { before, after };
        recordLinkChange(service, "link", id, anotherId, values, { now });
      }
      service.updateLastUpdated();
    })
  );
  return true;
}

export const standingLinkIds = (service: PlenifyService) =>
  new Set(
    linksOf(service)
      .filter((link) => joinsTwoTransactions(service, link))
      .map((link) => link.id)
  );

export function undoTransferAcceptance(service: PlenifyService, linkId: string, now = Date.now()) {
  const link = linksOf(service).find((each) => each.id === linkId);
  if (!link || !joinsTwoTransactions(service, link)) return;
  const sides = [
    { id: link.from, otherId: link.to, marked: link.fromMarked },
    { id: link.to, otherId: link.from, marked: link.toMarked },
  ];
  service.store.transaction(() =>
    asOneAction(service, () => {
      service.store.delRow(Tables.links, linkId);
      for (const { id, otherId, marked } of sides) {
        const givenBack = marked && cellOf(service, id, "mark") === TransactionMark.TRANSFER;
        if (givenBack) service.store.delCell(Tables.transactions, id, "mark");
        const before = givenBack ? { mark: TransactionMark.TRANSFER } : {};
        const after = { ...(givenBack ? { mark: "" } : {}), [UNDONE_LINK]: linkId };
        recordLinkChange(service, "unlink", id, otherId, { before, after }, { now });
      }
      service.updateLastUpdated();
    })
  );
}

export function transfersWithoutAnotherSide(service: PlenifyService): Transaction[] {
  const linked = new Set(
    linksOf(service)
      .filter((link) => joinsTwoTransactions(service, link))
      .flatMap(({ from, to }) => [from, to])
  );
  const newestFirst = (a: Transaction, b: Transaction) => (b.date.getTime() || 0) - (a.date.getTime() || 0);
  return service
    .getTransactionByProps({} as Transaction)
    .ALL.filter(({ id, mark }) => mark === TransactionMark.TRANSFER && !linked.has(id!))
    .sort(newestFirst);
}
