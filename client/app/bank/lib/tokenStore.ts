import { openDatabase } from "@app/services/browserStorage";
import type { BankConnection } from "./wire";

const STORE = "connections";

export interface StoredConnectionToken {
  connectionId: string;
  token: string;
  validUntil: string;
  institution: string;
  connection?: BankConnection;
  needsRenewal?: boolean;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = openDatabase("bankTokens", 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "connectionId" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const tokenStore = {
  save: (entry: StoredConnectionToken) => run("readwrite", (s) => s.put(entry)).then(() => undefined),
  remove: (connectionId: string) => run("readwrite", (s) => s.delete(connectionId)).then(() => undefined),
  list: () => run<StoredConnectionToken[]>("readonly", (s) => s.getAll()),
  tokenFor: (connectionId: string | undefined) =>
    connectionId
      ? run<StoredConnectionToken | undefined>("readonly", (s) => s.get(connectionId)).then((entry) => entry?.token)
      : Promise.resolve(undefined),
};
