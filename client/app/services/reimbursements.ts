import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { asOneAction, changesOf, writeChange } from "./changeHistory";
import { categoriesOrDefault, partsOf } from "./parts";
import { isoDate } from "./sourceRecords";
import { isFiniteNumber } from "./storedTransactions";
import {
  categoriesOf,
  changedValuesOf,
  setCategories,
  transactionValuesOf,
  TransactionValues,
} from "./transactionValues";
import { editedFieldsOf } from "./userEdits";
import type { ChangeStamp, MovedLink } from "./linkedTransactions";
import {
  cents,
  centsOf,
  descriptionMatches,
  isValidDate,
  SplitPart,
  Transaction,
  TransactionChanges,
  TransactionMark,
  TransactionType,
} from "../models/transaction";

const REIMBURSEMENT_LINK = "reimbursement";

export interface TransactionEnd {
  transaction: string;
  part: string;
}

export interface Portion {
  part: string;
  amount: number;
  excluded: boolean;
  categories: string[];
}

interface Side extends TransactionEnd {
  excluded: boolean;
  origin: string;
}

interface Link {
  id: string;
  expense: Side;
  payment: Side;
}

type Role = "expense" | "payment";

const ROLES: Role[] = ["expense", "payment"];

const END_OF: Record<Role, "from" | "to"> = { expense: "from", payment: "to" };

const sideOf = (row: Row, role: Role): Side => ({
  transaction: String(row[`${END_OF[role]}Transaction`] ?? ""),
  part: String(row[`${END_OF[role]}Part`] ?? ""),
  excluded: row[`${END_OF[role]}Excluded`] === true,
  origin: String(row[`${END_OF[role]}Origin`] ?? ""),
});

const cellsOf = (side: Side, role: Role) => ({
  [`${END_OF[role]}Transaction`]: side.transaction,
  [`${END_OF[role]}Part`]: side.part,
  [`${END_OF[role]}Excluded`]: side.excluded,
  [`${END_OF[role]}Origin`]: side.origin,
});

const linkIn = (service: PlenifyService, id: string): Link | undefined => {
  const row = service.store.getRow(Tables.links, id);
  return row.kind === REIMBURSEMENT_LINK
    ? { id, expense: sideOf(row, "expense"), payment: sideOf(row, "payment") }
    : undefined;
};

const exists = (service: PlenifyService, transactionId: string) =>
  service.store.hasRow(Tables.transactions, transactionId);

const rowsTouching = (service: PlenifyService, transactionId: string): Link[] =>
  service.store.getRowIds(Tables.links).flatMap((id) => {
    const link = linkIn(service, id);
    return link && ROLES.some((role) => link[role].transaction === transactionId) ? [link] : [];
  });

const linksAt = (service: PlenifyService, transactionId: string) =>
  rowsTouching(service, transactionId).filter((link) => ROLES.every((role) => exists(service, link[role].transaction)));

const roleAt = (link: Link, transactionId: string): Role =>
  link.expense.transaction === transactionId ? "expense" : "payment";

const otherRole = (role: Role): Role => (role === "expense" ? "payment" : "expense");

const holderOf = (service: PlenifyService, { transaction, part }: TransactionEnd) =>
  rowsTouching(service, transaction)
    .map((link) => ({ id: link.id, role: roleAt(link, transaction), side: link[roleAt(link, transaction)] }))
    .find(({ side }) => side.part === part);

export const isReimbursementLinked = (service: PlenifyService, transactionId: string) =>
  linksAt(service, transactionId).length > 0;

export const lockedPartsOf = (service: PlenifyService, transactionId: string): ReadonlySet<string> =>
  new Set(linksAt(service, transactionId).map((link) => link[roleAt(link, transactionId)].part));

const markOf = (service: PlenifyService, transactionId: string) =>
  String(service.store.getCell(Tables.transactions, transactionId, "mark") ?? "");

function setMark(service: PlenifyService, transactionId: string, mark: string) {
  if (mark) service.store.setCell(Tables.transactions, transactionId, "mark", mark);
  else service.store.delCell(Tables.transactions, transactionId, "mark");
}

const sameCategories = (a: string[], b: string[]) => [...a].sort().join("|") === [...b].sort().join("|");

function portionsOf({ split, mark, amount, tags }: Transaction): Portion[] {
  if (split) return split.map(({ id, ...part }) => ({ part: id, ...part }));
  if (mark === TransactionMark.TRANSFER) return [];
  return [{ part: "", amount, excluded: mark === TransactionMark.EXCLUDED, categories: tags }];
}

const canTakePart = (transaction: Transaction, type: TransactionType) =>
  transaction.transactionType === type &&
  isValidDate(transaction.date) &&
  isFiniteNumber(transaction.amount) &&
  transaction.amount > 0;

const paymentPortions = (transaction: Transaction) =>
  canTakePart(transaction, TransactionType.INCOME)
    ? portionsOf(transaction).filter((portion) => !portion.excluded)
    : [];

const expensePortions = (service: PlenifyService, transaction: Transaction) =>
  canTakePart(transaction, TransactionType.EXPENSE)
    ? portionsOf(transaction).filter(
        (portion) => !portion.excluded || !holderOf(service, { transaction: transaction.id!, part: portion.part })
      )
    : [];

const sameMoney = (service: PlenifyService, one: Transaction, other: Transaction) => {
  const isSample = (id: string) => service.store.getCell(Tables.transactions, id, "sample") === true;
  return one.currency === other.currency && isSample(one.id!) === isSample(other.id!);
};

export function reimbursablePartsOf(service: PlenifyService, transactionId: string) {
  const transaction = service.getTransaction(transactionId);
  return transaction ? paymentPortions(transaction).map(({ part, amount }) => ({ part, amount })) : [];
}

export interface ExpenseToReimburse {
  transaction: Transaction;
  choices: Portion[];
}

function isFoundBy(search: string, { transaction, choices }: ExpenseToReimburse) {
  const text = search.trim();
  if (!text) return true;
  const amount = Number(text.replace(/[.,](?=\d{3}(\D|$))/g, "").replace(",", "."));
  const amounts = [transaction.amount, ...choices.map((choice) => choice.amount)];
  return (
    descriptionMatches(transaction.description, text) ||
    transaction.date.toLocaleDateString().includes(text) ||
    isoDate(transaction.date).includes(text) ||
    (Number.isFinite(amount) && amounts.some((each) => cents(each) === cents(amount)))
  );
}

export function expensesToReimburse(
  service: PlenifyService,
  payment: TransactionEnd,
  search = ""
): ExpenseToReimburse[] {
  const from = service.getTransaction(payment.transaction);
  if (!from) return [];
  return service
    .getTransactionByProps({} as Transaction)
    .ALL.filter((transaction) => transaction.id !== from.id && sameMoney(service, from, transaction))
    .map((transaction) => ({ transaction, choices: expensePortions(service, transaction) }))
    .filter((found) => found.choices.length > 0 && isFoundBy(search, found))
    .sort((a, b) => b.transaction.date.getTime() - a.transaction.date.getTime());
}

function exclude(service: PlenifyService, transaction: Transaction, portion: Portion, amount: number): Side {
  const transactionId = transaction.id!;
  const total = cents(portion.amount);
  const excluded = !portion.excluded;
  const parts = partsOf(service, transactionId);
  if (amount === total) {
    if (!portion.part) setMark(service, transactionId, TransactionMark.EXCLUDED);
    else {
      service.setParts(
        transactionId,
        parts.map((part) => (part.id === portion.part ? { ...part, excluded: true } : part))
      );
    }
    return { transaction: transactionId, part: portion.part, excluded, origin: "" };
  }
  const source: SplitPart = parts.find((part) => part.id === portion.part) ?? {
    id: v4(),
    amount: portion.amount,
    categories: portion.categories,
    excluded: portion.excluded,
  };
  const rest = { ...source, amount: (total - amount) / 100 };
  const carved = { id: v4(), amount: amount / 100, categories: source.categories, excluded: true };
  service.setParts(
    transactionId,
    portion.part ? [...parts.map((part) => (part.id === rest.id ? rest : part)), carved] : [rest, carved]
  );
  if (!portion.part) setMark(service, transactionId, "");
  return { transaction: transactionId, part: carved.id, excluded, origin: rest.id };
}

function setOrigin(service: PlenifyService, linkId: string, role: Role, origin: string) {
  service.store.setCell(Tables.links, linkId, `${END_OF[role]}Origin`, origin);
}

function mergeTargetOf(service: PlenifyService, parts: SplitPart[], part: SplitPart, { transaction, origin }: Side) {
  const seen = new Set([part.id]);
  let target = parts.find((each) => each.id === origin);
  while (target && !seen.has(target.id)) {
    const holder = holderOf(service, { transaction, part: target.id });
    if (!holder) return target;
    if (!holder.side.origin) {
      setOrigin(service, holder.id, holder.role, part.id);
      return undefined;
    }
    seen.add(target.id);
    const next = holder.side.origin;
    target = parts.find((each) => each.id === next);
  }
  return undefined;
}

function merge(service: PlenifyService, transactionId: string, parts: SplitPart[], one: SplitPart, other: SplitPart) {
  const [kept, gone] = parts.indexOf(one) < parts.indexOf(other) ? [one, other] : [other, one];
  for (const link of rowsTouching(service, transactionId)) {
    const role = roleAt(link, transactionId);
    if (link[role].origin === gone.id) setOrigin(service, link.id, role, kept.id);
  }
  const amount = centsOf([kept.amount, gone.amount]) / 100;
  return parts.filter((part) => part !== gone).map((part) => (part === kept ? { ...part, amount } : part));
}

function writePartsOrWhole(service: PlenifyService, transactionId: string, parts: SplitPart[]) {
  if (parts.length !== 1) return service.setParts(transactionId, parts);
  const [only] = parts;
  service.setParts(transactionId, []);
  if (!sameCategories(only.categories, categoriesOf(service, transactionId))) {
    setCategories(service, transactionId, only.categories);
  }
  setMark(service, transactionId, only.excluded ? TransactionMark.EXCLUDED : "");
  const holder = holderOf(service, { transaction: transactionId, part: only.id });
  if (holder) service.store.setCell(Tables.links, holder.id, `${END_OF[holder.role]}Part`, "");
}

function release(service: PlenifyService, side: Side) {
  const { transaction: transactionId } = side;
  if (!exists(service, transactionId)) return;
  if (!side.part) {
    if (side.excluded && markOf(service, transactionId) === TransactionMark.EXCLUDED) setMark(service, transactionId, "");
    return;
  }
  const parts = partsOf(service, transactionId);
  const part = parts.find((each) => each.id === side.part);
  if (!part) return;
  if (side.excluded) part.excluded = false;
  const target = mergeTargetOf(service, parts, part, side);
  const merged = target && target.excluded === part.excluded;
  writePartsOrWhole(service, transactionId, merged ? merge(service, transactionId, parts, target, part) : parts);
}

const valuesChangedSince = (service: PlenifyService, transactionId: string, before: TransactionValues) =>
  changedValuesOf(before, transactionValuesOf(service, transactionId), ["mark", "split", "tags"]);

function recordChange(
  service: PlenifyService,
  action: "reimburse" | "undoReimbursement",
  transactionId: string,
  otherId: string,
  linkId: string,
  values: { before: TransactionValues; after: TransactionValues },
  { now, automatic = false }: ChangeStamp
) {
  const after = { ...values.after, reimbursement: linkId };
  writeChange(service, transactionId, action, { automatic, chosen: otherId, before: values.before, after }, now);
}

export function reimburse(service: PlenifyService, payment: TransactionEnd, expense: TransactionEnd, now = Date.now()) {
  const paid = service.getTransaction(payment.transaction);
  const spent = service.getTransaction(expense.transaction);
  if (!paid || !spent || !sameMoney(service, paid, spent)) return false;
  const given = paymentPortions(paid).find((portion) => portion.part === payment.part);
  const owed = expensePortions(service, spent).find((portion) => portion.part === expense.part);
  if (!given || !owed) return false;
  const amount = Math.min(cents(given.amount), cents(owed.amount));
  service.store.transaction(() =>
    asOneAction(service, () => {
      const spentBefore = transactionValuesOf(service, expense.transaction);
      const paidBefore = transactionValuesOf(service, payment.transaction);
      const linkId = v4();
      service.store.setRow(Tables.links, linkId, {
        kind: REIMBURSEMENT_LINK,
        ...cellsOf(exclude(service, spent, owed, amount), "expense"),
        ...cellsOf(exclude(service, paid, given, amount), "payment"),
      });
      const spentValues = valuesChangedSince(service, expense.transaction, spentBefore);
      const paidValues = valuesChangedSince(service, payment.transaction, paidBefore);
      recordChange(service, "reimburse", expense.transaction, payment.transaction, linkId, spentValues, { now });
      recordChange(service, "reimburse", payment.transaction, expense.transaction, linkId, paidValues, { now });
      service.updateLastUpdated();
    })
  );
  return true;
}

function remove(service: PlenifyService, linkId: string, stamp: ChangeStamp) {
  const link = linkIn(service, linkId);
  if (!link) return;
  service.store.delRow(Tables.links, linkId);
  for (const role of ROLES) {
    const side = link[role];
    if (!exists(service, side.transaction)) continue;
    const before = transactionValuesOf(service, side.transaction);
    release(service, side);
    const values = valuesChangedSince(service, side.transaction, before);
    const otherId = link[otherRole(role)].transaction;
    recordChange(service, "undoReimbursement", side.transaction, otherId, linkId, values, stamp);
  }
}

export function undoReimbursement(service: PlenifyService, linkId: string, now = Date.now()) {
  if (!linkIn(service, linkId)) return;
  service.store.transaction(() =>
    asOneAction(service, () => {
      remove(service, linkId, { now });
      service.updateLastUpdated();
    })
  );
}

export function removeReimbursementsOf(service: PlenifyService, deletedIds: ReadonlySet<string>, now: number) {
  for (const linkId of service.store.getRowIds(Tables.links)) {
    const link = linkIn(service, linkId);
    if (link && ROLES.some((role) => deletedIds.has(link[role].transaction))) remove(service, linkId, { now });
  }
}

const isExcluded = (service: PlenifyService, { transaction, part }: Side) =>
  part
    ? partsOf(service, transaction).some((each) => each.id === part && each.excluded)
    : markOf(service, transaction) === TransactionMark.EXCLUDED;

function stillHolds(service: PlenifyService, { expense, payment }: Link) {
  const cell = (side: Side, name: "currency" | "transactionType") =>
    service.store.getCell(Tables.transactions, side.transaction, name);
  return (
    isExcluded(service, expense) &&
    isExcluded(service, payment) &&
    cell(expense, "currency") === cell(payment, "currency") &&
    cell(expense, "transactionType") === TransactionType.EXPENSE &&
    cell(payment, "transactionType") === TransactionType.INCOME
  );
}

export function settleReimbursements(service: PlenifyService, transactionIds: string[], stamp: ChangeStamp) {
  const broken = transactionIds.flatMap((id) => linksAt(service, id)).filter((link) => !stillHolds(service, link));
  if (broken.length) asOneAction(service, () => broken.forEach((link) => remove(service, link.id, stamp)));
}

function changesAPart(service: PlenifyService, transactionId: string, part: string, split: SplitPart[]) {
  const stored = partsOf(service, transactionId).find((each) => each.id === part);
  const asked = split.find((each) => each.id === part);
  return (
    !stored ||
    !asked ||
    cents(asked.amount) !== cents(stored.amount) ||
    asked.excluded !== stored.excluded ||
    !sameCategories(categoriesOrDefault(service, asked.categories), stored.categories)
  );
}

export function changesWhatAReimbursementHolds(service: PlenifyService, changes: TransactionChanges) {
  const { id, mark, amount, transactionType, split } = changes;
  const held = [...lockedPartsOf(service, id)];
  if (!held.length) return false;
  const row = service.store.getRow(Tables.transactions, id);
  if (transactionType !== undefined && transactionType !== row.transactionType) return true;
  return held.some((part) => {
    if (part) return split !== undefined && changesAPart(service, id, part, split);
    return (
      (mark !== undefined && mark !== (row.mark ?? "")) ||
      (amount !== undefined && cents(amount) !== cents(Number(row.amount))) ||
      !!split?.length
    );
  });
}

export function wouldUndoAReimbursement(service: PlenifyService, { id, accountId }: TransactionChanges) {
  const currency = accountId && service.store.getCell(Tables.accounts, accountId, "currency");
  if (!currency || currency === service.store.getCell(Tables.transactions, id, "currency")) return false;
  return isReimbursementLinked(service, id);
}

export const UNDO_REIMBURSEMENT_FIRST = "Undo the reimbursement to change this.";

export function assertReimbursementKept(service: PlenifyService, changes: TransactionChanges) {
  if (changesWhatAReimbursementHolds(service, changes)) throw new Error(UNDO_REIMBURSEMENT_FIRST);
}

export function reimbursementsOf(service: PlenifyService, transactionId: string) {
  const links = linksAt(service, transactionId);
  const transaction = links.length ? service.getTransaction(transactionId)! : undefined;
  return links.map((link) => {
    const role = roleAt(link, transactionId);
    const { part } = link[role];
    const amount = part ? (transaction!.split?.find((each) => each.id === part)?.amount ?? 0) : transaction!.amount;
    return { id: link.id, role, amount, otherId: link[otherRole(role)].transaction };
  });
}

export const givenBackOf = (service: PlenifyService, transactionId: string) =>
  centsOf(
    reimbursementsOf(service, transactionId)
      .filter((link) => link.role === "expense")
      .map((link) => link.amount)
  ) / 100;

interface State {
  mark: string;
  tags: string[];
  parts: SplitPart[];
}

type Lineage = Record<string, Record<string, string>>;

export interface ChangedByAMatch {
  before: State & { lineage: Lineage };
  after: State;
  handEdits?: number;
}

const stateOf = (service: PlenifyService, transactionId: string): State => ({
  mark: markOf(service, transactionId),
  tags: categoriesOf(service, transactionId),
  parts: partsOf(service, transactionId),
});

const comparableState = ({ mark, tags, parts }: State) =>
  JSON.stringify([
    mark,
    [...tags].sort(),
    parts.map(({ id, amount, categories, excluded }) => [id, amount, [...categories].sort(), excluded]),
  ]);

const lineageOf = (service: PlenifyService, transactionId: string): Lineage =>
  Object.fromEntries(
    rowsTouching(service, transactionId).map((link) => {
      const role = roleAt(link, transactionId);
      const { part, origin } = link[role];
      return [link.id, { [`${END_OF[role]}Part`]: part, [`${END_OF[role]}Origin`]: origin }];
    })
  );

function restoreState(service: PlenifyService, transactionId: string, state: ChangedByAMatch["before"]) {
  setMark(service, transactionId, state.mark);
  if (!sameCategories(state.tags, categoriesOf(service, transactionId))) {
    setCategories(service, transactionId, state.tags);
  }
  service.setParts(transactionId, state.parts);
  for (const [linkId, cells] of Object.entries(state.lineage)) {
    if (service.store.hasRow(Tables.links, linkId)) service.store.setPartialRow(Tables.links, linkId, cells);
  }
}

function canCarry(service: PlenifyService, fromId: string, toId: string, links: Link[]) {
  const from = service.getTransaction(fromId)!;
  const to = service.getTransaction(toId)!;
  const sameMovement =
    cents(from.amount) === cents(to.amount) &&
    from.transactionType === to.transactionType &&
    sameMoney(service, from, to);
  const linked = Object.values(service.store.getTable(Tables.links)).some(
    (row) => row.fromTransaction === toId || row.toTransaction === toId
  );
  const counts = !to.mark && !editedFieldsOf(service, toId).includes("mark");
  const excludedAlready = to.mark === TransactionMark.EXCLUDED && links.every((link) => !link[roleAt(link, fromId)].part);
  return sameMovement && !to.split && !linked && (counts || excludedAlready);
}

function carry(service: PlenifyService, fromId: string, toId: string, links: Link[], stamp: ChangeStamp) {
  const before = transactionValuesOf(service, toId);
  const state = { ...stateOf(service, toId), lineage: {} };
  const wasExcluded = markOf(service, toId) === TransactionMark.EXCLUDED;
  const parts = partsOf(service, fromId);
  const newIds = new Map(parts.map((part) => [part.id, v4()]));
  if (parts.length) {
    const fromTags = categoriesOf(service, fromId);
    const toTags = categoriesOf(service, toId);
    service.setParts(
      toId,
      parts.map((part) => ({
        ...part,
        id: newIds.get(part.id)!,
        categories: sameCategories(part.categories, fromTags) ? toTags : part.categories,
      }))
    );
  } else {
    setMark(service, toId, markOf(service, fromId));
  }
  const moved: MovedLink[] = links.map((link) => {
    const row = service.store.getRow(Tables.links, link.id);
    const role = roleAt(link, fromId);
    const { part, origin, excluded } = link[role];
    const side = {
      transaction: toId,
      part: newIds.get(part) ?? "",
      origin: newIds.get(origin) ?? "",
      excluded: excluded && !wasExcluded,
    };
    service.store.setPartialRow(Tables.links, link.id, cellsOf(side, role));
    const otherId = link[otherRole(role)].transaction;
    recordChange(service, "reimburse", otherId, toId, link.id, { before: {}, after: {} }, stamp);
    return { id: link.id, row, moved: true };
  });
  const changed: ChangedByAMatch = {
    before: state,
    after: stateOf(service, toId),
    handEdits: handEditsOfMarkOrSplit(service, toId),
  };
  return { links: moved.map((entry) => ({ ...entry, changed })), values: valuesChangedSince(service, toId, before) };
}

function drop(service: PlenifyService, fromId: string, links: Link[], stamp: ChangeStamp): MovedLink[] {
  const rows = links.map((link) => service.store.getRow(Tables.links, link.id));
  const otherSides = links.map((link) => link[otherRole(roleAt(link, fromId))]);
  const earlier = new Map(
    otherSides.map(({ transaction }) => [
      transaction,
      {
        state: { ...stateOf(service, transaction), lineage: lineageOf(service, transaction) },
        values: transactionValuesOf(service, transaction),
      },
    ])
  );
  for (const link of links) {
    const current = linkIn(service, link.id)!;
    service.store.delRow(Tables.links, link.id);
    release(service, current[otherRole(roleAt(current, fromId))]);
  }
  return links.map((link, index) => {
    const otherId = otherSides[index].transaction;
    const { state, values } = earlier.get(otherId)!;
    const difference = valuesChangedSince(service, otherId, values);
    recordChange(service, "undoReimbursement", otherId, fromId, link.id, difference, stamp);
    const changed: ChangedByAMatch = { before: state, after: stateOf(service, otherId) };
    return { id: link.id, row: rows[index], moved: false, changed };
  });
}

export function handOverReimbursements(service: PlenifyService, fromId: string, toId: string, stamp: ChangeStamp) {
  const unchanged = { before: {} as TransactionValues, after: {} as TransactionValues };
  const links = linksAt(service, fromId);
  if (!links.length) return { links: [] as MovedLink[], values: unchanged };
  if (canCarry(service, fromId, toId, links)) return carry(service, fromId, toId, links, stamp);
  return { links: drop(service, fromId, links, stamp), values: unchanged };
}

export const isReimbursementRow = (row: Row) => row.kind === REIMBURSEMENT_LINK;

const handEditsOfMarkOrSplit = (service: PlenifyService, transactionId: string) =>
  changesOf(service, transactionId).filter(
    ({ action, after }) => action === "edit" && (after.mark !== undefined || after.split !== undefined)
  ).length;

function clearCarried(
  service: PlenifyService,
  survivorId: string,
  returningIds: string[],
  { before, after, handEdits = 0 }: ChangedByAMatch
) {
  if (!returningIds.length && handEditsOfMarkOrSplit(service, survivorId) > handEdits) return;
  const untouched =
    comparableState(stateOf(service, survivorId)) === comparableState(after) &&
    rowsTouching(service, survivorId).every((link) => returningIds.includes(link.id));
  const carried: Side = { transaction: survivorId, part: "", origin: "", excluded: before.mark !== TransactionMark.EXCLUDED };
  for (const id of returningIds) {
    const { part, origin } = linkIn(service, id)![roleAt(linkIn(service, id)!, survivorId)];
    service.store.delRow(Tables.links, id);
    if (!untouched) release(service, { ...carried, part, origin });
  }
  if (untouched) return restoreState(service, survivorId, before);
  releaseWhatOnlyTheMoveExcluded(service, carried, after);
}

function releaseWhatOnlyTheMoveExcluded(service: PlenifyService, carried: Side, after: State) {
  const current = partsOf(service, carried.transaction);
  const mergedByHand = !current.length && after.parts.length && editedFieldsOf(service, carried.transaction).includes("mark");
  if (mergedByHand) return;
  const splitByHand = after.parts.length && editedFieldsOf(service, carried.transaction).includes("split");
  const excludedByTheMove = splitByHand ? after.parts.filter(({ excluded }) => excluded) : current;
  const moved = current.length ? excludedByTheMove.map(({ id }) => id) : [""];
  const holders = moved.map((part) => ({ part, holder: holderOf(service, { transaction: carried.transaction, part }) }));
  const free = holders.filter(({ holder }) => !holder).map(({ part }) => part);
  for (const part of free) release(service, { ...carried, part });
  if (!carried.excluded) return;
  const parts = partsOf(service, carried.transaction);
  for (const { part, holder } of holders) {
    if (!holder || holder.side.excluded) continue;
    const end = END_OF[holder.role];
    service.store.setCell(Tables.links, holder.id, `${end}Excluded`, true);
    if (parts.some(({ id }) => id === holder.side.origin)) continue;
    const held = parts.find(({ id }) => id === part);
    const alike = parts.find(({ id, categories }) => free.includes(id) && sameCategories(categories, held!.categories));
    service.store.setCell(Tables.links, holder.id, `${end}Origin`, part ? (alike?.id ?? "") : "");
  }
}

export function giveBackReimbursements(
  service: PlenifyService,
  links: MovedLink[],
  survivorId: string,
  absorbedId: string,
  stamp: ChangeStamp
) {
  const entries = links.map((entry) => {
    const role: Role = entry.row.fromTransaction === absorbedId ? "expense" : "payment";
    return { ...entry, role, otherId: sideOf(entry.row, otherRole(role)).transaction };
  });
  const returning = entries.filter(({ id, moved, role, otherId, changed }) => {
    if (!exists(service, otherId)) return false;
    if (moved) return linkIn(service, id)?.[role].transaction === survivorId;
    return comparableState(stateOf(service, otherId)) === comparableState(changed!.after);
  });
  const carried = entries.find((entry) => entry.moved)?.changed;
  if (carried) {
    const returningIds = returning.filter((entry) => entry.moved).map((entry) => entry.id);
    clearCarried(service, survivorId, returningIds, carried);
  }
  for (const { id, row, moved, otherId, changed } of returning) {
    const before = transactionValuesOf(service, otherId);
    if (!moved) restoreState(service, otherId, changed!.before);
    service.store.setRow(Tables.links, id, row);
    recordChange(service, "reimburse", otherId, absorbedId, id, valuesChangedSince(service, otherId, before), stamp);
  }
  for (const entry of entries) {
    if (!returning.includes(entry)) release(service, sideOf(entry.row, entry.role));
  }
}
