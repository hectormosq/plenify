"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Loader from "@app/components/loader";
import { bankApi } from "../lib/api";
import { useBankData } from "../lib/BankDataContext";
import classes from "../bank.module.scss";

/** The bank redirects here after login with ?code=…&state=… (or ?error=…). */
function Callback() {
  const params = useSearchParams();
  const router = useRouter();
  const { ready, sync } = useBankData();
  const [error, setError] = useState<string>();
  const [connected, setConnected] = useState(false);
  const started = useRef(false);
  const synced = useRef(false);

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
      .then(() => setConnected(true))
      .catch((e) => setError(e.message));
  }, [params]);

  // Once connected and the local store is ready, pull the history and go to the list.
  useEffect(() => {
    if (!connected || !ready || synced.current) return;
    synced.current = true;
    sync().finally(() => router.replace("/bank"));
  }, [connected, ready, sync, router]);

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
      <p>{connected ? "Bank connected. Downloading transactions…" : "Finishing the bank connection…"}</p>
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
