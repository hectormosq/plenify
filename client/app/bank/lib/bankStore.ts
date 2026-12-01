import { createStore, Store } from "tinybase";
import {
  createIndexedDbPersister,
  IndexedDbPersister,
} from "tinybase/persisters/persister-indexed-db";
import { BankAccount, BankTransaction, BankTransactionRow, SyncError } from "./types";

/**
 * Separate local dataset for bank data. Its own IndexedDB database
 * ("plenify-bank"), fully independent of the existing "plenify" store.
 */
export const BANK_STORE_NAME = "plenify-bank";

export const tablesSchema = {
  accounts: {
    connectionId: { type: "string" },
    name: { type: "string" },
    ibanMasked: { type: "string", default: "" },
    currency: { type: "string", default: "EUR" },
    institution: { type: "string" },
  },
  transactions: {
    source: { type: "string" },
    accountId: { type: "string" },
    externalId: { type: "string" },
    date: { type: "number" },
    bookingDate: { type: "string" },
    amount: { type: "number" },
    currency: { type: "string", default: "EUR" },
    description: { type: "string", default: "" },
    counterparty: { type: "string", default: "" },
    categoryId: { type: "string", default: "" },
    categorySource: { type: "string", default: "" },
    importedAt: { type: "number" },
  },
} as const;

export const valuesSchema = {
  lastSyncAt: { type: "number", default: 0 },
  lastSyncErrors: { type: "string", default: "[]" },
} as const;

let store: Store | undefined;
let persister: IndexedDbPersister | undefined;
let ready: Promise<Store> | undefined;

/** Browser-only. Loads the persisted data once and auto-saves afterwards. */
export function initBankStore(): Promise<Store> {
  if (!ready) {
    store = createStore().setTablesSchema(tablesSchema).setValuesSchema(valuesSchema);
    persister = createIndexedDbPersister(store, BANK_STORE_NAME);
    ready = (async () => {
      await persister!.startAutoLoad();
      await persister!.startAutoSave();
      return store!;
    })();
  }
  return ready;
}

export function readTransactions(s: Store): BankTransaction[] {
  const table = s.getTable("transactions") as unknown as Record<string, BankTransactionRow>;
  return Object.entries(table)
    .map(([id, row]) => ({ ...row, id }))
    .sort((a, b) => b.date - a.date || a.description.localeCompare(b.description));
}

export function readAccounts(s: Store): BankAccount[] {
  const table = s.getTable("accounts") as unknown as Record<string, Omit<BankAccount, "id">>;
  return Object.entries(table).map(([id, row]) => ({ ...row, id }));
}

export function readSyncErrors(s: Store): SyncError[] {
  try {
    return JSON.parse(String(s.getValue("lastSyncErrors") ?? "[]"));
  } catch {
    return [];
  }
}
