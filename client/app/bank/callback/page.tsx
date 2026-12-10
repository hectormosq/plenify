"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Loader from "@app/components/loader";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { bankApi } from "../lib/api";
import { CompletedBankConnection, saveConnectionToken } from "../lib/syncBanks";
import ChooseAccounts from "../components/ChooseAccounts";
import classes from "../bank.module.scss";

type Phase = "completing" | "choosing" | "syncing";

function Callback() {
  const params = useSearchParams();
  const router = useRouter();
  const { idle, bankSyncing, bankSync, bankAccountsChosen } = usePlenifyState();
  const [error, setError] = useState<string>();
  const [phase, setPhase] = useState<Phase>("completing");
  const [completed, setCompleted] = useState<CompletedBankConnection>();
  const started = useRef(false);
  const [storeReady, setStoreReady] = useState(false);
  const sawSyncing = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get("code");
    const state = params.get("state");
    const bankError = params.get("error_description") ?? params.get("error");
    if (bankError || !code || !state) {
      setError(bankError ?? "The bank did not return an authorization code.");
      return;
    }
    bankApi
      .completeConnection(code, state)
      .then(async (result) => {
        await saveConnectionToken(result);
        setCompleted(result);
        setPhase("choosing");
      })
      .catch((e) => setError(e.message));
  }, [params]);

  useEffect(() => {
    if (phase !== "syncing") return;
    if (bankSyncing) sawSyncing.current = true;
    else if (sawSyncing.current && idle) {
      if (bankSync?.failure) setError(bankSync.failure);
      else router.replace("/transaction-list");
    }
  }, [phase, bankSyncing, bankSync, idle, router]);

  useEffect(() => {
    if (idle) setStoreReady(true);
  }, [idle]);

  if (error) {
    return (
      <div className={`${classes.card} ${classes.empty}`}>
        <p className={classes.negative}>Connection failed: {error}</p>
        <p>
          <Link href="/bank/connections">Back to connections</Link>
        </p>
      </div>
    );
  }
  if (phase === "choosing" && completed && storeReady) {
    return (
      <div className={classes.card}>
        <ChooseAccounts
          connection={completed.connection}
          busy={!idle}
          onConfirm={(choices) => {
            setPhase("syncing");
            bankAccountsChosen({ connection: completed.connection, choices });
          }}
        />
      </div>
    );
  }
  return (
    <div className={`${classes.card} ${classes.empty}`}>
      <Loader />
      <p>
        {phase === "completing"
          ? "Finishing the bank connection…"
          : phase === "choosing"
            ? "Bank connected. Loading your Accounts…"
            : "Bank connected. Downloading transactions…"}
      </p>
    </div>
  );
}

export default function BankCallbackPage() {
  return (
    <Suspense fallback={<Loader />}>
      <Callback />
    </Suspense>
  );
}
