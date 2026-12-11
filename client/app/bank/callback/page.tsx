"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Loader from "@app/components/loader";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { bankApi } from "../lib/api";
import { CompletedBankConnection, saveConnectionToken } from "../lib/syncBanks";
import ChooseAccounts from "../components/ChooseAccounts";
import { CONTROL_PANEL_LINKING_GUIDE, needsControlPanelLinking } from "../lib/controlPanelLinking";
import { pendingRenewal } from "../lib/renewal";
import { tokenStore } from "../lib/tokenStore";
import { plenifyService } from "@app/services";
import { connectionAwaitsChoice } from "@app/services/bankIngest";
import classes from "../bank.module.scss";

type Phase = "completing" | "choosing" | "syncing" | "noAccounts";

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
    const renewing = pendingRenewal.take();
    tokenStore
      .list()
      .then((tokens) => tokens.find((t) => t.connectionId === renewing)?.token)
      .then((previousToken) => bankApi.completeConnection(code, state, previousToken))
      .then(async (result) => {
        if (needsControlPanelLinking(result.connection)) {
          setCompleted(result);
          setPhase("noAccounts");
          return;
        }
        await saveConnectionToken(result);
        setCompleted(result);
        setPhase("choosing");
      })
      .catch((e) => setError(e.message));
  }, [params]);

  useEffect(() => {
    if (phase !== "syncing") return;
    if (bankSyncing) sawSyncing.current = true;
    else if (sawSyncing.current) {
      if (bankSync?.failure) setError(bankSync.failure);
      else router.replace("/transaction-list");
    }
  }, [phase, bankSyncing, bankSync, router]);

  useEffect(() => {
    if (idle) setStoreReady(true);
  }, [idle]);

  useEffect(() => {
    if (phase !== "choosing" || !completed || !storeReady) return;
    if (connectionAwaitsChoice(plenifyService, completed.connection)) return;
    setPhase("syncing");
    bankAccountsChosen({ connection: completed.connection, choices: [] });
  }, [phase, completed, storeReady, bankAccountsChosen]);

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
  if (phase === "noAccounts" && completed) {
    return (
      <div className={`${classes.card} ${classes.empty}`}>
        <p className={classes.negative}>{completed.connection.institution.name} returned no accounts.</p>
        <p>
          Enable Banking only shares accounts you have linked in its Control Panel first. Link this
          bank&apos;s accounts there, then connect it again.
        </p>
        <p>
          <a href={CONTROL_PANEL_LINKING_GUIDE} target="_blank" rel="noreferrer">
            How to link accounts in the Control Panel
          </a>
        </p>
        <p>
          <Link href="/bank/connections">Connect again</Link>
        </p>
      </div>
    );
  }
  if (phase === "choosing" && completed && storeReady) {
    return (
      <div className={classes.card}>
        <ChooseAccounts
          connection={completed.connection}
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
