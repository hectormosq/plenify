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
import { initBankStore, readAccounts, readTransactions } from "./bankStore";
import { BankAccount, BankTransaction } from "./types";

/**
 * Read-only view of the PoC's separate "plenify-bank" store, kept only for the
 * old /bank and /bank/overview pages until the PoC is retired. Bank sync now
 * writes to the main store (see syncBanks.ts); nothing new arrives here.
 */
interface BankData {
  ready: boolean;
  transactions: BankTransaction[];
  accounts: BankAccount[];
  categories: Categories;
  setCategory: (transactionId: string, categoryId: string) => void;
}

const BankDataContext = createContext<BankData | null>(null);

async function fetchCategories(): Promise<Categories> {
  const res = await fetch("/api/v1/categories");
  if (!res.ok) throw new Error("Could not load categories");
  return (await res.json()).data.categories;
}

export function BankDataProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<Store | null>(null);
  const [version, setVersion] = useState(0);
  const [categories, setCategories] = useState<Categories>({});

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

  const setCategory = useCallback((transactionId: string, categoryId: string) => {
    storeRef.current?.setPartialRow("transactions", transactionId, {
      categoryId,
      categorySource: "manual",
    });
  }, []);

  const store = storeRef.current;
  const value = useMemo<BankData>(
    () => ({
      ready: !!store,
      transactions: store ? readTransactions(store) : [],
      accounts: store ? readAccounts(store) : [],
      categories,
      setCategory,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version, categories, setCategory]
  );

  return <BankDataContext.Provider value={value}>{children}</BankDataContext.Provider>;
}

export function useBankData(): BankData {
  const ctx = useContext(BankDataContext);
  if (!ctx) throw new Error("useBankData must be used inside <BankDataProvider>");
  return ctx;
}
