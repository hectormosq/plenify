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
import classes from "./setup.module.scss";

const PREVIEW_PAGE_SIZE = 20;

const newAccountFor = (group: LegacyAccountGroup): AccountTarget => ({
  action: "create",
  name: group.name,
  kind: DEFAULT_ACCOUNT_KIND,
  currency: group.currency,
});

const formatDate = (date: Date) => date.toLocaleDateString();

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

const describeGroup = (group: LegacyAccountGroup) =>
  [
    plural(group.count, "transaction"),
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
              <td className={classes.date}>{transaction.date ? formatDate(transaction.date) : "No valid date"}</td>
              <td>{transaction.description}</td>
              <td className={transaction.transactionType === "INCOME" ? classes.income : classes.expense}>
                {transaction.transactionType === "INCOME" ? "" : "-"}
                {transaction.amount} {transaction.currency}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={classes.muted}>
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

function GroupDetail({
  group,
  onAssigned,
  onBack,
}: {
  group: LegacyAccountGroup;
  onAssigned: () => void;
  onBack: () => void;
}) {
  const accounts = useMemo(
    () => listOwnAccounts(plenifyService).sort((a, b) => b.createdTs - a.createdTs),
    []
  );
  const [target, setTarget] = useState<AccountTarget>(() => newAccountFor(group));

  const assign = () => {
    assignLegacyAccounts(plenifyService, { [group.value]: target });
    onAssigned();
  };

  return (
    <section className={classes.detail} aria-label={`${group.name} details`}>
      <div className={classes.back}>
        <Button size="small" onClick={onBack}>
          Back to the list
        </Button>
      </div>
      <h3 className={classes.detailTitle}>{group.name}</h3>
      <div className={classes.muted}>{describeGroup(group)}</div>
      <div className={classes.target}>
        <AccountPicker
          value={target}
          onChange={setTarget}
          accounts={accounts}
          suggestedName={group.name}
          suggestedCurrency={group.currency}
        />
        <Button variant="contained" onClick={assign} disabled={!isCompleteTarget(target)}>
          Assign {plural(group.count, "transaction")}
        </Button>
      </div>
      <GroupPreview group={group} />
    </section>
  );
}

function SetUpAccounts() {
  const router = useRouter();
  const next = useSearchParams().get("next") || "/dashboard";
  const { storeReady } = usePlenifyState();
  const [groups, setGroups] = useState<LegacyAccountGroup[] | null>(null);
  const [selectedValue, setSelectedValue] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const refreshGroups = () => setGroups(listLegacyAccountGroups(plenifyService));

  useEffect(() => {
    if (storeReady) setGroups(listLegacyAccountGroups(plenifyService));
  }, [storeReady]);

  if (!groups) return <Loader />;

  const selected = groups.find((group) => group.value === selectedValue) ?? groups[0];

  if (!groups.length) {
    return (
      <div className={classes.page}>
        <h2>Set up your Accounts</h2>
        <p className={classes.muted}>Every Transaction belongs to an Account.</p>
        <Button variant="contained" onClick={() => router.replace(next)}>
          Continue
        </Button>
      </div>
    );
  }

  return (
    <div className={classes.page}>
      <h2>Set up your Accounts</h2>
      <p className={classes.muted}>
        These Transactions have an account typed as text. Pick a value, check its Transactions and assign it to a new
        or an existing Account. An Account created here can take other values next.
      </p>
      <div className={`${classes.layout} ${detailOpen ? classes.detailOpen : ""}`}>
        <ul className={classes.list} aria-label="Values not in an Account yet">
          {groups.map((group) => (
            <li key={group.value}>
              <button
                type="button"
                className={`${classes.item} ${group.value === selected?.value ? classes.itemSelected : ""}`}
                aria-current={group.value === selected?.value}
                onClick={() => {
                  setSelectedValue(group.value);
                  setDetailOpen(true);
                }}
              >
                <span className={classes.itemName}>{group.name}</span>
                <span className={classes.itemCount}>
                  {group.count}
                  {group.withoutDate > 0 && (
                    <span className={classes.warning} title={`${group.withoutDate} without a valid date`}>
                      {" "}
                      ⚠
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {selected && (
          <GroupDetail
            key={selected.value}
            group={selected}
            onAssigned={() => {
              setSelectedValue(null);
              refreshGroups();
            }}
            onBack={() => setDetailOpen(false)}
          />
        )}
      </div>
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
