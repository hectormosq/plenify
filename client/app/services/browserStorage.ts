import type { MergeableStore, Store } from "tinybase";
import { createIndexedDbPersister } from "tinybase/persisters/persister-indexed-db";

export const LOCAL_STORAGE_KEYS = {
  lastBankSync: "plenify.bank.lastSync",
  uploadDrafts: "plenify:uploadDrafts:v2",
  legacyUploadDrafts: "plenify:uploadDrafts:v1",
  colorScheme: "plenify.colorScheme",
  muiLightColorScheme: "color-scheme-light",
  muiDarkColorScheme: "color-scheme-dark",
  nextAuthBroadcast: "nextauth.message",
} as const;

export const LOCAL_STORAGE_PREFIXES = {
  uploadDraftRows: "plenify:uploadDraftRows:v2:",
} as const;

export const SESSION_STORAGE_KEYS = {
  renewingBankConnection: "plenify.bank.renewing",
} as const;

export const DATABASES = {
  store: "plenify",
  bankTokens: "plenify-bank-tokens",
} as const;

export interface StoredItem {
  read(): string | null;
  write(value: string): void;
  remove(): void;
}

const itemIn = (storage: () => Storage, key: string): StoredItem => ({
  read: () => storage().getItem(key),
  write: (value) => storage().setItem(key, value),
  remove: () => storage().removeItem(key),
});

export const localItem = (name: keyof typeof LOCAL_STORAGE_KEYS) =>
  itemIn(() => localStorage, LOCAL_STORAGE_KEYS[name]);

export const localItemOf = (prefix: keyof typeof LOCAL_STORAGE_PREFIXES, suffix: string) =>
  itemIn(() => localStorage, LOCAL_STORAGE_PREFIXES[prefix] + suffix);

export const sessionItem = (name: keyof typeof SESSION_STORAGE_KEYS) =>
  itemIn(() => sessionStorage, SESSION_STORAGE_KEYS[name]);

export const openDatabase = (name: keyof typeof DATABASES, version: number) =>
  indexedDB.open(DATABASES[name], version);

export const createStorePersister = (store: Store | MergeableStore) =>
  createIndexedDbPersister(store, DATABASES.store);

const deleteDatabase = (name: string) =>
  new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });

const keysOf = (storage: Storage) =>
  Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key) => key !== null);

export async function clearBrowserStorageBesidesStore() {
  const prefixes = Object.values(LOCAL_STORAGE_PREFIXES);
  const keysUnderPrefixes = keysOf(localStorage).filter((key) => prefixes.some((prefix) => key.startsWith(prefix)));
  for (const key of [...Object.values(LOCAL_STORAGE_KEYS), ...keysUnderPrefixes]) localStorage.removeItem(key);
  for (const key of Object.values(SESSION_STORAGE_KEYS)) sessionStorage.removeItem(key);
  const otherDatabases = Object.values(DATABASES).filter((name) => name !== DATABASES.store);
  await Promise.all(otherDatabases.map(deleteDatabase));
}
