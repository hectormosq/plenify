import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { DEFAULT_CURRENCY } from "../models/currencies";
import type { AccountTarget } from "./bankIngest";

export const UNASSIGNED_GROUP_NAME = "Unassigned";

export const normalizeLegacyAccount = (value: unknown) => String(value ?? "").trim().toLocaleLowerCase();

export interface LegacyAccountGroup {
  value: string;
  name: string;
  count: number;
  from: Date;
  to: Date;
  currency: string;
}

const mostFrequent = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
};

function transactionsWithoutAccount(service: PlenifyService) {
  return Object.entries(service.store.getTable(Tables.transactions)).filter(
    ([, row]) => !row.accountId && row.sample !== true
  );
}

export function listLegacyAccountGroups(service: PlenifyService): LegacyAccountGroup[] {
  const groups = new Map<string, { spellings: string[]; dates: number[]; currencies: string[] }>();
  for (const [, row] of transactionsWithoutAccount(service)) {
    const value = normalizeLegacyAccount(row.account);
    const group = groups.get(value) ?? { spellings: [], dates: [], currencies: [] };
    group.spellings.push(String(row.account ?? "").trim());
    group.dates.push(Number(row.date));
    group.currencies.push(String(row.currency || DEFAULT_CURRENCY));
    groups.set(value, group);
  }
  return [...groups]
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    .map(([value, { spellings, dates, currencies }]) => ({
      value,
      name: value === "" ? UNASSIGNED_GROUP_NAME : mostFrequent(spellings),
      count: dates.length,
      from: new Date(Math.min(...dates)),
      to: new Date(Math.max(...dates)),
      currency: mostFrequent(currencies),
    }));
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
        store.setRow(Tables.accounts, accountId, {
          name: target.name.trim(),
          kind: target.kind,
          currency: target.currency,
          sample: false,
          createdTs: now,
        });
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

export async function restoreBackup(service: PlenifyService, json: string) {
  const store = service.store;
  const records = store.getTable(Tables.legacyAccounts);
  const accounts = Object.fromEntries(
    Object.values(records).flatMap((record) => {
      const accountId = String(record.account);
      return store.hasRow(Tables.accounts, accountId) ? [[accountId, store.getRow(Tables.accounts, accountId)]] : [];
    })
  );
  await service.importDb(json);
  store.transaction(() => {
    for (const [accountId, account] of Object.entries(accounts)) {
      if (!store.hasRow(Tables.accounts, accountId)) store.setRow(Tables.accounts, accountId, account);
    }
    for (const [recordId, record] of Object.entries(records)) {
      if (!store.hasRow(Tables.legacyAccounts, recordId)) store.setRow(Tables.legacyAccounts, recordId, record);
    }
  });
  reassignKnownLegacyAccounts(service);
  await service.persister.save();
}

export const hasTransactionsWithoutAccount = (service: PlenifyService) =>
  transactionsWithoutAccount(service).length > 0;
