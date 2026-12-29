import { v4 } from "uuid";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { DEFAULT_CURRENCY } from "../models/currencies";
import { foldFileSourcesOf } from "./fileImports";
import { settleLinks } from "./linkedTransactions";

export const ACCOUNT_KINDS = ["Current", "Savings", "Card", "Cash", "Investment"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
export const DEFAULT_ACCOUNT_KIND: AccountKind = "Current";

export const accountName = (service: PlenifyService, accountId: string) =>
  String(service.store.getCell(Tables.accounts, accountId, "name") ?? "");

export interface AccountView {
  id: string;
  name: string;
  kind: AccountKind;
  currency: string;
  sample: boolean;
  createdTs: number;
}

export function listAccounts(service: PlenifyService): AccountView[] {
  return Object.entries(service.store.getTable(Tables.accounts)).map(([id, a]) => ({
    id,
    name: String(a.name ?? ""),
    kind: String(a.kind || DEFAULT_ACCOUNT_KIND) as AccountKind,
    currency: String(a.currency || DEFAULT_CURRENCY),
    sample: a.sample === true,
    createdTs: Number(a.createdTs ?? 0),
  }));
}

export const listOwnAccounts = (service: PlenifyService) => listAccounts(service).filter((account) => !account.sample);

export function accountsToOffer(service: PlenifyService, currentAccountId?: string) {
  const accounts = listAccounts(service);
  const current = accounts.find((account) => account.id === currentAccountId);
  return accounts.filter(
    (account) =>
      (!account.sample || account.id === currentAccountId) && (!current || account.currency === current.currency)
  );
}

export interface NewAccount {
  name: string;
  kind: AccountKind;
  currency: string;
}

export function createAccount(
  service: PlenifyService,
  account: NewAccount,
  sample = false,
  now = Date.now(),
  accountId: string = v4()
) {
  service.store.setRow(Tables.accounts, accountId, {
    name: account.name.trim(),
    kind: account.kind,
    currency: account.currency,
    sample,
    createdTs: now,
  });
  service.updateLastUpdated();
  return accountId;
}

export type AccountTarget = ({ action: "create" } & NewAccount) | { action: "addTo"; accountId: string };

export const accountIdFor = (service: PlenifyService, target: AccountTarget) =>
  target.action === "addTo" ? target.accountId : createAccount(service, target);

export const targetCurrency = (target: AccountTarget | null, accounts: AccountView[]) =>
  target?.action === "create"
    ? target.currency
    : accounts.find((account) => account.id === target?.accountId)?.currency ?? DEFAULT_CURRENCY;

export const defaultAccountTarget = (accounts: AccountView[], currency: string): AccountTarget =>
  accounts.length
    ? { action: "addTo", accountId: accounts[0].id }
    : { action: "create", name: "", kind: DEFAULT_ACCOUNT_KIND, currency };

export function renameAccount(service: PlenifyService, accountId: string, name: string) {
  if (!service.store.hasRow(Tables.accounts, accountId) || !name.trim()) return;
  service.store.setCell(Tables.accounts, accountId, "name", name.trim());
  service.updateLastUpdated();
}

export function setAccountKind(service: PlenifyService, accountId: string, kind: AccountKind) {
  if (!service.store.hasRow(Tables.accounts, accountId) || !ACCOUNT_KINDS.includes(kind)) return;
  service.store.setCell(Tables.accounts, accountId, "kind", kind);
  service.updateLastUpdated();
}

const repointReferences = (
  service: PlenifyService,
  table: Tables.transactions | Tables.sources | Tables.legacyAccounts,
  cell: "accountId" | "account",
  fromId: string,
  intoId: string
) => {
  for (const [rowId, row] of Object.entries(service.store.getTable(table))) {
    if (row[cell] === fromId) service.store.setCell(table, rowId, cell, intoId);
  }
};

const canMerge = (from: AccountView, into: AccountView) =>
  from.id !== into.id && from.currency === into.currency && from.sample === into.sample;

export function mergeTargets(service: PlenifyService, fromAccountId: string) {
  const accounts = listAccounts(service);
  const from = accounts.find((account) => account.id === fromAccountId);
  return from ? accounts.filter((into) => canMerge(from, into)) : [];
}

export function mergeAccounts(service: PlenifyService, fromAccountId: string, intoAccountId: string) {
  if (!mergeTargets(service, fromAccountId).some((into) => into.id === intoAccountId)) return false;
  let failure: { error: unknown } | undefined;
  service.store.transaction(
    () => {
      try {
        repointReferences(service, Tables.transactions, "accountId", fromAccountId, intoAccountId);
        repointReferences(service, Tables.sources, "account", fromAccountId, intoAccountId);
        repointReferences(service, Tables.legacyAccounts, "account", fromAccountId, intoAccountId);
        foldFileSourcesOf(service, intoAccountId);
        service.store.delRow(Tables.accounts, fromAccountId);
        settleLinks(service, service.store.getRowIds(Tables.transactions));
        service.updateLastUpdated();
      } catch (error) {
        failure = { error };
      }
    },
    () => failure !== undefined
  );
  if (failure) throw failure.error;
  return true;
}

export interface AccountSummary extends AccountView {
  transactionCount: number;
}

export interface AccountsOfBank {
  bank?: string;
  accounts: AccountSummary[];
}

const countBy = (rows: Record<string, Record<string, unknown>>, cell: string) => {
  const counts = new Map<string, number>();
  for (const row of Object.values(rows)) {
    const key = String(row[cell] ?? "");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

function bankByAccount(service: PlenifyService) {
  const banks = new Map<string, string>();
  for (const source of Object.values(service.store.getTable(Tables.sources))) {
    const account = String(source.account ?? "");
    if (source.bankAccountId && source.institution && !banks.has(account)) banks.set(account, String(source.institution));
  }
  return banks;
}

export function groupAccountsByBank(service: PlenifyService): AccountsOfBank[] {
  const transactionCounts = countBy(service.store.getTable(Tables.transactions), "accountId");
  const banks = bankByAccount(service);
  const groups = new Map<string | undefined, AccountSummary[]>();
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  for (const account of listAccounts(service).sort(byName)) {
    const bank = banks.get(account.id);
    groups.set(bank, [...(groups.get(bank) ?? []), { ...account, transactionCount: transactionCounts.get(account.id) ?? 0 }]);
  }
  return [...groups]
    .sort(([a], [b]) => (a === undefined ? 1 : b === undefined ? -1 : a.localeCompare(b)))
    .map(([bank, accounts]) => ({ bank, accounts }));
}
