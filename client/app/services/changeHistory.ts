import { v4 } from "uuid";
import type { Row } from "tinybase";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";

export type ChangeAction =
  | "match"
  | "undoMatch"
  | "detach"
  | "differentMovements"
  | "undoDifferentMovements"
  | "dismiss"
  | "restore";

export interface NewChange {
  automatic: boolean;
  record: string;
  candidates?: string[];
  chosen?: string;
  secondsToDecide?: number;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export interface Change extends Required<NewChange> {
  id: string;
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

function changesWhere(service: PlenifyService, keep: (row: Row) => boolean): Change[] {
  return Object.entries(service.store.getTable(Tables.changes))
    .filter(([, row]) => keep(row))
    .map(([id, row]) => changeOf(id, row))
    .sort((a, b) => a.ts - b.ts);
}

export const changesOf = (service: PlenifyService, transactionId: string) =>
  changesWhere(service, (row) => row.transaction === transactionId);

export const changesOfRecord = (service: PlenifyService, recordId: string) =>
  changesWhere(service, (row) => row.record === recordId);
