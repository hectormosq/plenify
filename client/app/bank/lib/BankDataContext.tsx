"use client";

import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Store } from "tinybase";
import { Categories } from "@app/models/categories";
import { initBankStore, readAccounts, readSyncErrors, readTransactions } from "./bankStore";
import { createCategorizer } from "./categorize";
import { ingest, latestBookingDates } from "./ingest";
import { BankApiSource } from "./sources/BankApiSource";
import { TransactionSource } from "./sources/TransactionSource";
import { BankAccount, BankTransaction, BankTransactionRow, SyncError } from "./types";
import { BankApiError } from "./api";

/** Auto-sync on page open at most this often (banks limit unattended pulls ~4/day). */
const AUTO_SYNC_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

interface BankData {
  ready: boolean;
  transactions: BankTransaction[];
  accounts: BankAccount[];
  categories: Categories;
  syncing: boolean;
  lastSyncAt: number;
  syncErrors: SyncError[];
  /** Set when the request itself failed (e.g. not signed in). */
  requestError?: { message: string; status: number };
  lastResult?: { added: number; updated: number };
  sync: () => Promise<void>;
  setCategory: (transactionId: string, categoryId: string) => void;
  clearLocalData: () => void;
}

const BankDataContext = createContext<BankData | null>(null);

async function fetchCategories(): Promise<Categories> {
  // Existing, read-only endpoint (the same list the rest of the app uses).
  const res = await fetch("/api/v1/categories");
  if (!res.ok) throw new Error("Could not load categories");
  return (await res.json()).data.categories;
}

export function BankDataProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Store | null>(null);
  const sourceRef = useRef<TransactionSource>(new BankApiSource());
  const [version, setVersion] = useState(0);
  const [categories, setCategories] = useState<Categories>({});
  const [syncing, setSyncing] = useState(false);
  const [requestError, setRequestError] = useState<BankData["requestError"]>();
  const [lastResult, setLastResult] = useState<BankData["lastResult"]>();
  const autoSynced = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);

  useEffect(() => {
    let listenerId: string | undefined;
    let cancelled = false;
    Promise.all([initBankStore(), fetchCategories().catch(() => ({}))]).then(
      ([store, cats]) => {
        if (cancelled) return;
        storeRef.current = store;
        setCategories(cats);
        listenerId = store.addDidFinishTransactionListener(() => setVersion((v) => v + 1));
        setVersion((v) => v + 1);
      }
    );
    return () => {
      cancelled = true;
      if (listenerId) storeRef.current?.delListener(listenerId);
    };
  }, []);

  const sync = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    // A sync already in flight (e.g. auto-sync + callback page): wait for it.
    if (inFlight.current) return inFlight.current;
    let resolve!: () => void;
    inFlight.current = new Promise<void>((r) => (resolve = r));
    setSyncing(true);
    setRequestError(undefined);
    try {
      const source = sourceRef.current;
      const readRows = () =>
        store.getTable("transactions") as unknown as Record<string, BankTransactionRow>;
      const since = latestBookingDates(Object.values(readRows()), source.id);
      // Categories may have failed to load on open; without them every rule
      // category in the overlap window would be cleared, so retry first.
      let cats = categories;
      if (!Object.keys(cats).length) {
        cats = await fetchCategories().catch(() => ({}));
        if (Object.keys(cats).length) setCategories(cats);
      }
      const result = await source.fetch(since);
      // Re-read after the fetch: the user may have edited categories meanwhile.
      const { rows, added, updated } = ingest(
        source.id,
        readRows(),
        result.transactions,
        Object.keys(cats).length ? createCategorizer(cats) : null
      );
      store.transaction(() => {
        // Accounts mirror the server's current connections; transaction history is kept.
        store.setTable(
          "accounts",
          Object.fromEntries(
            result.accounts.map(({ id, ...a }) => [id, { ...a, ibanMasked: a.ibanMasked ?? "" }])
          )
        );
        Object.entries(rows).forEach(([id, row]) =>
          store.setRow("transactions", id, row as unknown as Record<string, string | number>)
        );
        store.setValue("lastSyncAt", Date.now());
        store.setValue("lastSyncErrors", JSON.stringify(result.errors));
      });
      setLastResult({ added, updated });
    } catch (e) {
      setRequestError({
        message: e instanceof Error ? e.message : "Sync failed",
        status: e instanceof BankApiError ? e.status : 0,
      });
    } finally {
      setSyncing(false);
      inFlight.current = null;
      resolve();
    }
  }, [categories]);

  const store = storeRef.current;
  const ready = !!store;
  const lastSyncAt = store ? Number(store.getValue("lastSyncAt") ?? 0) : 0;

  // Sync on open when the data is stale.
  useEffect(() => {
    if (!ready || autoSynced.current) return;
    autoSynced.current = true;
    // The callback page syncs itself right after the new connection is saved.
    if (window.location.pathname.startsWith("/bank/callback")) return;
    if (Date.now() - lastSyncAt > AUTO_SYNC_MIN_INTERVAL_MS) sync();
  }, [ready, lastSyncAt, sync]);

  const setCategory = useCallback((transactionId: string, categoryId: string) => {
    // Always "manual", including "Uncategorized": a sync must not re-apply a rule
    // the user rejected.
    storeRef.current?.setPartialRow("transactions", transactionId, {
      categoryId,
      categorySource: "manual",
    });
  }, []);

  /** Wipes the local bank dataset only (the "plenify-bank" IndexedDB store). */
  const clearLocalData = useCallback(() => {
    const s = storeRef.current;
    if (!s) return;
    s.transaction(() => {
      s.delTables();
      s.delValues();
    });
    setLastResult(undefined);
  }, []);

  const value = useMemo<BankData>(
    () => ({
      ready,
      transactions: store ? readTransactions(store) : [],
      accounts: store ? readAccounts(store) : [],
      categories,
      syncing,
      lastSyncAt,
      syncErrors: store ? readSyncErrors(store) : [],
      requestError,
      lastResult,
      sync,
      setCategory,
      clearLocalData,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, ready, categories, syncing, requestError, lastResult, sync, setCategory, clearLocalData]
  );

  return <BankDataContext.Provider value={value}>{children}</BankDataContext.Provider>;
}

export function useBankData(): BankData {
  const ctx = useContext(BankDataContext);
  if (!ctx) throw new Error("useBankData must be used inside <BankDataProvider>");
  return ctx;
}
