"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  TextField,
} from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { signedAmount } from "@app/models/transaction";
import MarkLabel, { dimmedRow } from "@app/components/transactions/MarkLabel";
import { plenifyService } from "@app/services";
import { AccountTarget, DEFAULT_ACCOUNT_KIND, listOwnAccounts } from "@app/services/accounts";
import {
  assignLegacyAccounts,
  countLegacyAccountTransactions,
  deleteLegacyAccountTransactions,
  isFilteringLegacyAccountTransactions,
  LegacyAccountGroup,
  LegacyAccountTransactionFilter,
  listLegacyAccountGroups,
  listLegacyAccountTransactions,
} from "@app/services/legacyAccounts";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import AccountPicker, { isCompleteTarget } from "@app/components/accounts/AccountPicker";
import Loader from "@app/components/loader";
import TransactionLink from "@app/components/transactions/TransactionLink";
import SplitLabel from "@app/components/transactions/SplitLabel";
import { dateRange, formatDate, plural } from "@app/components/accounts/wording";
import classes from "./setup.module.scss";

const PREVIEW_PAGE_SIZE = 20;

const newAccountFor = (group: LegacyAccountGroup): AccountTarget => ({
  action: "create",
  name: group.name,
  kind: DEFAULT_ACCOUNT_KIND,
  currency: group.currency,
});

const describeGroup = (group: LegacyAccountGroup) =>
  [
    plural(group.count, "transaction"),
    ...dateRange(group),
    ...(group.withoutDate ? [`${group.withoutDate} without a valid date`] : []),
  ].join(" · ");

function DeleteFilteredDialog({
  count,
  group,
  onClose,
  onConfirm,
}: {
  count: number;
  group: LegacyAccountGroup;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>Delete {plural(count, "transaction")}?</DialogTitle>
      <DialogContent>
        <DialogContentText>
          The {plural(count, "transaction")} shown for {group.name} will be deleted with their Categories and
          History. This can&apos;t be undone.
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button color="error" variant="contained" onClick={onConfirm}>
          Delete {plural(count, "transaction")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function GroupPreview({ group, onDeleted }: { group: LegacyAccountGroup; onDeleted: () => void }) {
  const [shown, setShown] = useState(PREVIEW_PAGE_SIZE);
  const [filter, setFilter] = useState<LegacyAccountTransactionFilter>({ withoutDateOnly: false, search: "" });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const transactions = useMemo(
    () => listLegacyAccountTransactions(plenifyService, group.value, 0, shown, filter),
    [group, shown, filter]
  );
  const matching = useMemo(
    () => countLegacyAccountTransactions(plenifyService, group.value, filter),
    [group, filter]
  );
  const filtering = isFilteringLegacyAccountTransactions(filter);

  const changeFilter = (change: LegacyAccountTransactionFilter) => {
    setFilter((current) => ({ ...current, ...change }));
    setShown(PREVIEW_PAGE_SIZE);
  };

  const deleteMatching = () => {
    deleteLegacyAccountTransactions(plenifyService, group.value, filter);
    setConfirmingDelete(false);
    setFilter({ withoutDateOnly: false, search: "" });
    setShown(PREVIEW_PAGE_SIZE);
    onDeleted();
  };

  return (
    <div className={classes.preview}>
      <div className={classes.filters}>
        <TextField
          size="small"
          label="Search descriptions"
          value={filter.search}
          onChange={(event) => changeFilter({ search: event.target.value })}
        />
        {group.withoutDate > 0 && (
          <FormControlLabel
            control={
              <Checkbox
                checked={filter.withoutDateOnly}
                onChange={(event) => changeFilter({ withoutDateOnly: event.target.checked })}
              />
            }
            label="Only Transactions without a valid date"
          />
        )}
        {filtering && matching > 0 && (
          <Button color="error" onClick={() => setConfirmingDelete(true)}>
            Delete {plural(matching, "transaction")}
          </Button>
        )}
      </div>
      <table>
        <tbody>
          {transactions.map((transaction) => (
            <tr key={transaction.id} className={dimmedRow(transaction.mark)}>
              <td className={classes.date}>{transaction.date ? formatDate(transaction.date) : "No valid date"}</td>
              <td>
                <TransactionLink id={transaction.id} description={transaction.description} />{" "}
                <MarkLabel mark={transaction.mark} />{" "}
                <SplitLabel split={transaction.split} currency={transaction.currency} />
              </td>
              <td className={transaction.transactionType === "INCOME" ? classes.income : classes.expense}>
                <Amount
                  value={signedAmount(transaction.amount, transaction.transactionType)}
                  currency={transaction.currency}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={classes.muted}>
        Showing {transactions.length} of {matching}
      </div>
      {transactions.length < matching && (
        <Button size="small" onClick={() => setShown((current) => current + PREVIEW_PAGE_SIZE)}>
          Show more
        </Button>
      )}
      {confirmingDelete && (
        <DeleteFilteredDialog
          count={matching}
          group={group}
          onClose={() => setConfirmingDelete(false)}
          onConfirm={deleteMatching}
        />
      )}
    </div>
  );
}

function GroupDetail({
  group,
  onAssigned,
  onDeleted,
  onBack,
}: {
  group: LegacyAccountGroup;
  onAssigned: () => void;
  onDeleted: () => void;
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
      <GroupPreview group={group} onDeleted={onDeleted} />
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
            onDeleted={refreshGroups}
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
