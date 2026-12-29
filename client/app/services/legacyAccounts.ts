import type PlenifyService from "./plenify";
import type { RestoreOptions } from "./plenify";
import { Tables } from "./plenify";
import { DEFAULT_CURRENCY } from "../models/currencies";
import { AccountTarget, createAccount } from "./accounts";
import { descriptionMatches, isTransactionMark, SplitPart, TransactionMark } from "../models/transaction";
import { partsByTransaction } from "./parts";
import { recordLegacyTransactions } from "./sourceRecords";
import { changeDurably } from "./durableChange";
import { writingData } from "./dataWriters";
import { deleteTransactions } from "./transactionsNeedingAttention";

export const UNASSIGNED_GROUP_NAME = "Unassigned";

export const normalizeLegacyAccount = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase();

export interface LegacyAccountGroup {
  value: string;
  name: string;
  count: number;
  withoutDate: number;
  from?: Date;
  to?: Date;
  currency: string;
}

const mostFrequent = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
};

const validDate = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

function transactionsWithoutAccount(service: PlenifyService) {
  return Object.entries(service.store.getTable(Tables.transactions)).filter(
    ([, row]) => !row.accountId && row.sample !== true
  );
}

export function listLegacyAccountGroups(service: PlenifyService): LegacyAccountGroup[] {
  const groups = new Map<string, { spellings: string[]; dates: number[]; count: number; currencies: string[] }>();
  for (const [, row] of transactionsWithoutAccount(service)) {
    const value = normalizeLegacyAccount(row.account);
    const group = groups.get(value) ?? { spellings: [], dates: [], count: 0, currencies: [] };
    group.spellings.push(String(row.account ?? "").trim());
    const date = validDate(row.date);
    if (date !== undefined) group.dates.push(date);
    group.count++;
    group.currencies.push(String(row.currency || DEFAULT_CURRENCY));
    groups.set(value, group);
  }
  return [...groups]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    .map(([value, { spellings, dates, count, currencies }]) => ({
      value,
      name: value === "" ? UNASSIGNED_GROUP_NAME : mostFrequent(spellings),
      count,
      withoutDate: count - dates.length,
      ...(dates.length ? { from: new Date(Math.min(...dates)), to: new Date(Math.max(...dates)) } : {}),
      currency: mostFrequent(currencies),
    }));
}

export interface LegacyAccountTransaction {
  id: string;
  date?: Date;
  description: string;
  amount: number;
  currency: string;
  transactionType: string;
  mark?: TransactionMark;
  split?: SplitPart[];
}

export interface LegacyAccountTransactionFilter {
  withoutDateOnly?: boolean;
  search?: string;
}

export const isFilteringLegacyAccountTransactions = ({ withoutDateOnly, search }: LegacyAccountTransactionFilter) =>
  Boolean(withoutDateOnly || search?.trim());

function legacyAccountTransactionsMatching(
  service: PlenifyService,
  value: string,
  { withoutDateOnly = false, search = "" }: LegacyAccountTransactionFilter
) {
  return transactionsWithoutAccount(service).filter(
    ([, row]) =>
      normalizeLegacyAccount(row.account) === value &&
      (!withoutDateOnly || validDate(row.date) === undefined) &&
      descriptionMatches(String(row.description ?? ""), search)
  );
}

export function listLegacyAccountTransactions(
  service: PlenifyService,
  value: string,
  offset: number,
  limit: number,
  filter: LegacyAccountTransactionFilter = {}
): LegacyAccountTransaction[] {
  const parts = partsByTransaction(service);
  return legacyAccountTransactionsMatching(service, value, filter)
    .map(([id, row]) => {
      const date = validDate(row.date);
      return {
        id,
        ...(date !== undefined ? { date: new Date(date) } : {}),
        description: String(row.description ?? ""),
        amount: Number(row.amount),
        currency: String(row.currency || DEFAULT_CURRENCY),
        transactionType: String(row.transactionType ?? ""),
        ...(isTransactionMark(row.mark) ? { mark: row.mark } : {}),
        ...(parts[id] ? { split: parts[id] } : {}),
      };
    })
    .sort((a, b) => (b.date?.getTime() ?? -Infinity) - (a.date?.getTime() ?? -Infinity))
    .slice(offset, offset + limit);
}

export const countLegacyAccountTransactions = (
  service: PlenifyService,
  value: string,
  filter: LegacyAccountTransactionFilter = {}
) => legacyAccountTransactionsMatching(service, value, filter).length;

export function deleteLegacyAccountTransactions(
  service: PlenifyService,
  value: string,
  filter: LegacyAccountTransactionFilter
) {
  if (!isFilteringLegacyAccountTransactions(filter)) return 0;
  const transactionIds = legacyAccountTransactionsMatching(service, value, filter).map(([id]) => id);
  return deleteTransactions(service, transactionIds);
}

export const legacyAccountId = (value: string) => `legacy-account:${value}`;
const legacyAccountRowId = (value: string) => `value:${value}`;

function moveTransactionsToAccount(service: PlenifyService, accountIdOf: (value: string) => string | undefined) {
  let moved = 0;
  for (const [transactionId, row] of transactionsWithoutAccount(service)) {
    const accountId = accountIdOf(normalizeLegacyAccount(row.account));
    if (!accountId || !service.store.hasRow(Tables.accounts, accountId)) continue;
    service.store.setCell(Tables.transactions, transactionId, "accountId", accountId);
    service.store.delCell(Tables.transactions, transactionId, "account");
    moved++;
  }
  return moved;
}

export function assignLegacyAccounts(
  service: PlenifyService,
  targets: Record<string, AccountTarget>,
  now = Date.now()
) {
  const store = service.store;
  store.transaction(() => {
    const accountIdByValue = new Map<string, string>();
    for (const [value, target] of Object.entries(targets)) {
      const accountId = target.action === "addTo" ? target.accountId : legacyAccountId(value);
      if (target.action === "create" && !store.hasRow(Tables.accounts, accountId)) {
        createAccount(service, target, false, now, accountId);
      }
      if (!store.hasRow(Tables.accounts, accountId)) continue;
      store.setRow(Tables.legacyAccounts, legacyAccountRowId(value), { value, account: accountId });
      accountIdByValue.set(value, accountId);
    }
    moveTransactionsToAccount(service, (value) => accountIdByValue.get(value));
    service.updateLastUpdated();
  });
}

function recordedTargets(service: PlenifyService) {
  return new Map(
    Object.values(service.store.getTable(Tables.legacyAccounts)).map((row) => [String(row.value), String(row.account)])
  );
}

export function reassignKnownLegacyAccounts(service: PlenifyService) {
  const targets = recordedTargets(service);
  let moved = 0;
  service.store.transaction(() => {
    moved = moveTransactionsToAccount(service, (value) => targets.get(value));
    if (moved) service.updateLastUpdated();
  });
  return moved;
}

const BACKUP_NOT_STORED =
  "This browser could not store the Backup, so your earlier data was kept. Check the free space on this device and try again.";

export const restoreBackup = (service: PlenifyService, json: string, options: RestoreOptions = {}) =>
  writingData(() => replaceWithBackup(service, json, options));

async function replaceWithBackup(service: PlenifyService, json: string, options: RestoreOptions) {
  const store = service.store;
  const records = store.getTable(Tables.legacyAccounts);
  const accounts = Object.fromEntries(
    Object.values(records).flatMap((record) => {
      const accountId = String(record.account);
      return store.hasRow(Tables.accounts, accountId) ? [[accountId, store.getRow(Tables.accounts, accountId)]] : [];
    })
  );
  await changeDurably(
    service.persister,
    async () => {
      await service.importDb(json, options);
      store.transaction(() => {
        for (const [accountId, account] of Object.entries(accounts)) {
          if (!store.hasRow(Tables.accounts, accountId)) store.setRow(Tables.accounts, accountId, account);
        }
        for (const [recordId, record] of Object.entries(records)) {
          if (!store.hasRow(Tables.legacyAccounts, recordId)) store.setRow(Tables.legacyAccounts, recordId, record);
        }
      });
      reassignKnownLegacyAccounts(service);
      recordLegacyTransactions(service);
    },
    BACKUP_NOT_STORED
  );
}

export const hasTransactionsWithoutAccount = (service: PlenifyService) =>
  transactionsWithoutAccount(service).length > 0;
