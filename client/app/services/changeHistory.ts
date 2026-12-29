import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import type { MovedLink } from "./linkedTransactions";

export type ChangeAction =
  | "match"
  | "undoMatch"
  | "detach"
  | "differentMovements"
  | "undoDifferentMovements"
  | "dismiss"
  | "restore"
  | "edit"
  | "link"
  | "unlink"
  | "mirror"
  | "reimburse"
  | "undoReimbursement"
  | "notATransfer";

export interface NewChange {
  automatic: boolean;
  record?: string;
  candidates?: string[];
  chosen?: string;
  secondsToDecide?: number;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface Change extends Required<NewChange> {
  id: string;
  actionId: string;
  transaction: string;
  action: ChangeAction;
  ts: number;
}

export const parsedJson = <T>(text: unknown, fallback: T): T => {
  try {
    return JSON.parse(String(text ?? "")) as T;
  } catch {
    return fallback;
  }
};

const changeOf = (id: string, row: Row): Change => ({
  id,
  actionId: String(row.actionId ?? ""),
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

const actionsUnderWay = new WeakMap<PlenifyService, string>();

export function asOneAction<T>(service: PlenifyService, act: () => T): T {
  if (actionsUnderWay.has(service)) return act();
  actionsUnderWay.set(service, v4());
  try {
    return act();
  } finally {
    actionsUnderWay.delete(service);
  }
}

export function writeChange(
  service: PlenifyService,
  transactionId: string,
  action: ChangeAction,
  change: NewChange,
  now = Date.now()
) {
  service.store.setRow(Tables.changes, v4(), {
    transaction: transactionId,
    action,
    actionId: actionsUnderWay.get(service) ?? v4(),
    automatic: change.automatic,
    record: change.record ?? "",
    candidates: JSON.stringify(change.candidates ?? []),
    chosen: change.chosen ?? "",
    secondsToDecide: change.secondsToDecide ?? 0,
    before: JSON.stringify(change.before ?? {}),
    after: JSON.stringify(change.after ?? {}),
    ts: now,
  });
}

function changesWhere(service: PlenifyService, keep: (row: Row) => boolean): Change[] {
  return Object.entries(service.store.getTable(Tables.changes))
    .filter(([, row]) => keep(row))
    .map(([id, row]) => changeOf(id, row))
    .sort((a, b) => a.ts - b.ts);
}

export const changesOf = (service: PlenifyService, transactionId: string) =>
  changesWhere(service, (row) => row.transaction === transactionId);

export const ACCEPTED_LINK = "acceptedLink";
export const UNDONE_LINK = "undoneLink";

export const wasAcceptanceUndone = (service: PlenifyService, linkId: string) =>
  changesWhere(service, (row) => parsedJson<Record<string, unknown>>(row.after, {})[UNDONE_LINK] === linkId).length > 0;

export const changesOfRecord = (service: PlenifyService, recordId: string) =>
  changesWhere(service, (row) => row.record === recordId);

const changesOfSameAction = (service: PlenifyService, change: Change) =>
  change.actionId
    ? changesWhere(service, (row) => row.actionId === change.actionId)
    : changesOfRecord(service, change.record).filter(
        (other) => !!other.record && !other.actionId && other.action === change.action && other.ts === change.ts
      );

export const transactionsOfSameAction = (service: PlenifyService, change: Change) => [
  ...new Set(
    changesOfSameAction(service, change)
      .filter((other) => other.action === change.action)
      .map((other) => other.transaction)
      .filter((transactionId) => transactionId && transactionId !== change.transaction)
  ),
];

export interface AbsorbedTransaction {
  id: string;
  row: Row;
  tags: string[];
  links?: MovedLink[];
}

export const absorbedIn = (match: Change | undefined) => match?.before.absorbed as AbsorbedTransaction | undefined;

const SEPARATIONS: ChangeAction[] = ["undoMatch", "detach"];

function survivorOfEachAbsorbed(service: PlenifyService) {
  const joinsAndSeparations = changesWhere(
    service,
    (row) => SEPARATIONS.includes(row.action as ChangeAction) || (row.action === "match" && String(row.before).includes('"absorbed"'))
  );
  const survivors = new Map<string, string>();
  for (const change of joinsAndSeparations) {
    const absorbed = absorbedIn(change);
    if (absorbed) survivors.set(absorbed.id, change.transaction);
    else if (SEPARATIONS.includes(change.action)) survivors.delete(change.chosen);
  }
  for (const absorbedId of survivors.keys()) {
    if (service.store.hasRow(Tables.transactions, absorbedId)) survivors.delete(absorbedId);
  }
  return survivors;
}

export function absorbedFinder(service: PlenifyService) {
  const absorbedBy = new Map<string, string[]>();
  for (const [absorbedId, survivorId] of survivorOfEachAbsorbed(service)) {
    absorbedBy.set(survivorId, [...(absorbedBy.get(survivorId) ?? []), absorbedId]);
  }
  return (transactionIds: string[]) => {
    const ids = new Set(transactionIds);
    for (const id of ids) absorbedBy.get(id)?.forEach((absorbedId) => ids.add(absorbedId));
    return ids;
  };
}

export const withAbsorbed = (service: PlenifyService, transactionIds: string[]) =>
  absorbedFinder(service)(transactionIds);

export function changesWithAbsorbed(service: PlenifyService, transactionId: string) {
  const ids = withAbsorbed(service, [transactionId]);
  return changesWhere(service, (row) => ids.has(String(row.transaction)));
}

function removeChangesWhere(service: PlenifyService, isRemoved: (transactionId: string) => boolean) {
  const removed = Object.entries(service.store.getTable(Tables.changes)).filter(([, row]) =>
    isRemoved(String(row.transaction ?? ""))
  );
  for (const [changeId] of removed) service.store.delRow(Tables.changes, changeId);
  return removed.length;
}

export const removeChangesOf = (service: PlenifyService, transactionIds: ReadonlySet<string>) =>
  removeChangesWhere(service, (transactionId) => transactionIds.has(transactionId));

export function removeOrphanedChanges(service: PlenifyService) {
  const store = service.store;
  if (store.getValue("orphanedChangesRemoved") === true) return 0;
  let removed = 0;
  store.transaction(() => {
    const reachable = withAbsorbed(service, store.getRowIds(Tables.transactions));
    removed = removeChangesWhere(service, (transactionId) => !!transactionId && !reachable.has(transactionId));
    store.setValue("orphanedChangesRemoved", true);
    if (removed) service.updateLastUpdated();
  });
  return removed;
}
