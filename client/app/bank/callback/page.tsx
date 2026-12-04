"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Loader from "@app/components/loader";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { bankApi } from "../lib/api";
import { CompletedBankConnection } from "../lib/syncBanks";
import classes from "../bank.module.scss";

type Phase = "completing" | "saving" | "syncing";

/** The bank redirects here after login with ?code=…&state=… (or ?error=…). */
function Callback() {
  const params = useSearchParams();
  const router = useRouter();
  const { idle, bankSyncing, bankSync, bankConnected } = usePlenifyState();
  const [error, setError] = useState<string>();
  const [phase, setPhase] = useState<Phase>("completing");
  const [completed, setCompleted] = useState<CompletedBankConnection>();
  const started = useRef(false);
  const sawSyncing = useRef(false);

  // 1. Exchange the code for a connection token.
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
      .then((result) => {
        setCompleted(result);
        setPhase("saving");
      })
      .catch((e) => setError(e.message));
  }, [params]);

  // 2. Once the main store is loaded: keep the token, create the Accounts, then Sync.
  useEffect(() => {
    if (phase !== "saving" || !completed || !idle) return;
    setPhase("syncing");
    bankConnected(completed);
  }, [phase, completed, idle, bankConnected]);

  // 3. When the Sync is over, show the Transactions (or why it failed).
  useEffect(() => {
    if (phase !== "syncing") return;
    if (bankSyncing) sawSyncing.current = true;
    else if (sawSyncing.current && idle) {
      if (bankSync?.failure) setError(bankSync.failure);
      else router.replace("/transaction-list");
    }
  }, [phase, bankSyncing, bankSync, idle, router]);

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
  return (
    <div className={`${classes.card} ${classes.empty}`}>
      <Loader />
      <p>
        {phase === "completing" ? "Finishing the bank connection…" : "Bank connected. Downloading transactions…"}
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
