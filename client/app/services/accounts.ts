import { v4 } from "uuid";
import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { DEFAULT_CURRENCY } from "../models/currencies";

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

export const defaultAccountTarget = (accounts: AccountView[], currency: string): AccountTarget =>
  accounts.length
    ? { action: "addTo", accountId: accounts[0].id }
    : { action: "create", name: "", kind: DEFAULT_ACCOUNT_KIND, currency };
