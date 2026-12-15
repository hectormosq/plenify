"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@mui/material";
import { plenifyService } from "@app/services";
import { AccountTarget, DEFAULT_ACCOUNT_KIND, listOwnAccounts } from "@app/services/accounts";
import {
  assignLegacyAccounts,
  LegacyAccountGroup,
  listLegacyAccountGroups,
  listLegacyAccountTransactions,
} from "@app/services/legacyAccounts";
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

const PREVIEW_PAGE_SIZE = 20;

const describeGroup = (group: LegacyAccountGroup) =>
  [
    group.name,
    `${group.count} transaction${group.count === 1 ? "" : "s"}`,
    ...(group.from && group.to ? [`${formatDate(group.from)} – ${formatDate(group.to)}`] : []),
    ...(group.withoutDate ? [`${group.withoutDate} without a valid date`] : []),
  ].join(" · ");

function GroupPreview({ group }: { group: LegacyAccountGroup }) {
  const [shown, setShown] = useState(PREVIEW_PAGE_SIZE);
  const transactions = useMemo(
    () => listLegacyAccountTransactions(plenifyService, group.value, 0, shown),
    [group.value, shown]
  );

  return (
    <div className={classes.preview}>
      <table>
        <tbody>
          {transactions.map((transaction) => (
            <tr key={transaction.id}>
              <td className={classes.dateCell}>
                {transaction.date ? formatDate(transaction.date) : "No valid date"}
              </td>
              <td>{transaction.description}</td>
              <td className={transaction.transactionType === "INCOME" ? classes.positive : classes.negative}>
                {transaction.transactionType === "INCOME" ? "" : "-"}
                {transaction.amount} {transaction.currency}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={classes.subtext}>
        Showing {transactions.length} of {group.count}
      </div>
      {transactions.length < group.count && (
        <Button size="small" onClick={() => setShown((current) => current + PREVIEW_PAGE_SIZE)}>
          Show more
        </Button>
      )}
    </div>
  );
}

function SetUpAccounts() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/dashboard";
  const { storeReady } = usePlenifyState();
  const groups = useMemo(() => (storeReady ? listLegacyAccountGroups(plenifyService) : []), [storeReady]);
  const accounts = useMemo(() => (storeReady ? listOwnAccounts(plenifyService) : []), [storeReady]);
  const [targets, setTargets] = useState<Record<string, AccountTarget>>({});
  const [previewed, setPreviewed] = useState<Record<string, boolean>>({});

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
                    {describeGroup(group)}
                    <Button
                      size="small"
                      onClick={() => setPreviewed((current) => ({ ...current, [group.value]: !current[group.value] }))}
                    >
                      {previewed[group.value] ? "Hide transactions" : "Show transactions"}
                    </Button>
                  </div>
                  {previewed[group.value] && <GroupPreview group={group} />}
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
