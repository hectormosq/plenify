"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@mui/material";
import { plenifyService } from "@app/services";
import { AccountTarget, DEFAULT_ACCOUNT_KIND, listOwnAccounts } from "@app/services/bankIngest";
import { assignLegacyAccounts, LegacyAccountGroup, listLegacyAccountGroups } from "@app/services/legacyAccounts";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import AccountPicker, { isCompleteTarget } from "@app/components/accounts/AccountPicker";
import Loader from "@app/components/loader";
import classes from "@app/bank/bank.module.scss";

const newAccountFor = (group: LegacyAccountGroup): AccountTarget => ({
  action: "create",
  name: group.name,
  kind: DEFAULT_ACCOUNT_KIND,
  currency: group.currency,
});

const formatDate = (date: Date) => date.toLocaleDateString();

function SetUpAccounts() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/dashboard";
  const { storeReady } = usePlenifyState();
  const groups = useMemo(() => (storeReady ? listLegacyAccountGroups(plenifyService) : []), [storeReady]);
  const accounts = useMemo(() => (storeReady ? listOwnAccounts(plenifyService) : []), [storeReady]);
  const [targets, setTargets] = useState<Record<string, AccountTarget>>({});

  useEffect(() => {
    setTargets(Object.fromEntries(groups.map((group) => [group.value, newAccountFor(group)])));
  }, [groups]);

  if (!storeReady) return <Loader />;

  const everyTargetComplete = groups.every((group) => isCompleteTarget(targets[group.value] ?? null));

  const confirm = () => {
    assignLegacyAccounts(plenifyService, targets);
    router.replace(next);
  };

  return (
    <div style={{ padding: "1rem", maxWidth: 960, margin: "0 auto" }}>
      <h2>Set up your Accounts</h2>
      {groups.length === 0 ? (
        <>
          <p className={classes.subtext}>Every Transaction already belongs to an Account.</p>
          <Button variant="contained" onClick={() => router.replace(next)}>
            Continue
          </Button>
        </>
      ) : (
        <>
          <p className={classes.subtext}>
            These Transactions have an account typed as text. Choose the Account each one belongs to; until you
            confirm, nothing changes.
          </p>
          {groups.map((group) => {
            const target = targets[group.value];
            return (
              <div key={group.value} className={classes.connection} data-testid="legacy-account-group">
                <div style={{ flex: 1 }}>
                  <div className={classes.description}>
                    {group.name} · {group.count} transaction{group.count === 1 ? "" : "s"} ·{" "}
                    {formatDate(group.from)} – {formatDate(group.to)}
                  </div>
                  {target && (
                    <AccountPicker
                      value={target}
                      onChange={(changed) => setTargets((current) => ({ ...current, [group.value]: changed }))}
                      accounts={accounts}
                      suggestedName={group.name}
                      suggestedCurrency={group.currency}
                    />
                  )}
                </div>
              </div>
            );
          })}
          <Button variant="contained" onClick={confirm} disabled={!everyTargetComplete} style={{ marginTop: 12 }}>
            Create Accounts
          </Button>
        </>
      )}
    </div>
  );
}

export default function SetUpAccountsPage() {
  return (
    <Suspense fallback={<Loader />}>
      <SetUpAccounts />
    </Suspense>
  );
}
