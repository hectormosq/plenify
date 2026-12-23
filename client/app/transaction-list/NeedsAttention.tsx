"use client";

import { Fragment, useMemo, useState } from "react";
import {
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  MenuItem,
  TextField,
} from "@mui/material";
import Amount from "@app/components/amount/Amount";
import { plenifyService } from "@app/services";
import { listOwnAccounts } from "@app/services/accounts";
import {
  ATTENTION_PROBLEMS,
  AttentionFilter,
  AttentionProblem,
  deleteTransactions,
  filterTransactionsNeedingAttention,
  listTransactionsNeedingAttention,
  moveTransactionsToAccount,
  NO_ATTENTION_FILTER,
  setTransactionsDate,
  storedRecordHints,
  TRANSACTION_CELLS,
  TransactionNeedingAttention,
} from "@app/services/transactionsNeedingAttention";
import { plural } from "@app/components/accounts/wording";
import classes from "./NeedsAttention.module.scss";

const PAGE_SIZE = 100;

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const dateText = ({ cells }: TransactionNeedingAttention) =>
  isFiniteNumber(cells.date) ? new Date(cells.date).toLocaleDateString() : "No valid date";

const StoredAmount = ({ cells }: Pick<TransactionNeedingAttention, "cells">) =>
  isFiniteNumber(cells.amount) ? (
    <Amount value={cells.amount} currency={String(cells.currency ?? "")} />
  ) : (
    "No valid amount"
  );

const descriptionText = ({ cells }: TransactionNeedingAttention) =>
  String(cells.description ?? "").trim() || "No description";

const storedValueText = (cell: string, value: unknown) =>
  (cell === "date" || cell === "createdTs") && isFiniteNumber(value)
    ? `${value} (${new Date(value).toISOString()})`
    : JSON.stringify(value);

function StoredRecord({ transaction }: { transaction: TransactionNeedingAttention }) {
  const [copied, setCopied] = useState(false);
  const hints = storedRecordHints(transaction.cells);
  const cells = [
    ...TRANSACTION_CELLS,
    ...Object.keys(transaction.cells).filter((cell) => !TRANSACTION_CELLS.includes(cell)),
  ];
  const accountExpectedMissing = Boolean(transaction.cells.accountId);
  const json = JSON.stringify(
    {
      id: transaction.id,
      transaction: transaction.cells,
      categories: transaction.categories,
      sourceRecords: transaction.sourceRecords,
    },
    null,
    2
  );

  return (
    <div className={classes.record} aria-label={`Stored record of ${descriptionText(transaction)}`}>
      {hints.length > 0 && (
        <ul className={classes.hints}>
          {hints.map((hint) => (
            <li key={hint}>{hint}</li>
          ))}
        </ul>
      )}
      <table>
        <tbody>
          <tr>
            <th>id</th>
            <td>{transaction.id}</td>
          </tr>
          {cells.map((cell) => {
            const value = transaction.cells[cell];
            const notSet = value === undefined && cell === "account" && accountExpectedMissing;
            return (
              <tr key={cell}>
                <th>{cell}</th>
                <td className={value === undefined && !notSet ? classes.missing : undefined}>
                  {notSet ? "not set (has an Account)" : value === undefined ? "missing" : storedValueText(cell, value)}
                </td>
              </tr>
            );
          })}
          <tr>
            <th>Categories</th>
            <td>{transaction.categories.join(" › ") || "none"}</td>
          </tr>
          <tr>
            <th>Source records</th>
            <td>
              {transaction.sourceRecords.length
                ? JSON.stringify(transaction.sourceRecords)
                : "none: uploaded from a file or typed by hand"}
            </td>
          </tr>
        </tbody>
      </table>
      <Button
        size="small"
        onClick={() => navigator.clipboard.writeText(json).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy as JSON"}
      </Button>
    </div>
  );
}

function BulkActions({ transactionIds, onDone }: { transactionIds: string[]; onDone: () => void }) {
  const accounts = useMemo(() => listOwnAccounts(plenifyService), []);
  const [date, setDate] = useState("");
  const [accountId, setAccountId] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const count = transactionIds.length;

  const applyDate = () => {
    setTransactionsDate(plenifyService, transactionIds, new Date(`${date}T00:00:00`));
    setDate("");
    onDone();
  };

  const move = () => {
    moveTransactionsToAccount(plenifyService, transactionIds, accountId);
    setAccountId("");
    onDone();
  };

  const remove = () => {
    deleteTransactions(plenifyService, transactionIds);
    setConfirmingDelete(false);
    onDone();
  };

  return (
    <div className={classes.bulk} aria-label="Bulk actions">
      <strong>{plural(count, "transaction")} selected</strong>
      <TextField
        size="small"
        type="date"
        label="Date"
        InputLabelProps={{ shrink: true }}
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />
      <Button size="small" variant="outlined" disabled={!count || !date} onClick={applyDate}>
        Set date
      </Button>
      <TextField
        select
        size="small"
        label="Account"
        value={accountId}
        onChange={(event) => setAccountId(event.target.value)}
        className={classes.selectFilter}
      >
        {accounts.map((account) => (
          <MenuItem key={account.id} value={account.id}>
            {account.name}
          </MenuItem>
        ))}
      </TextField>
      <Button size="small" variant="outlined" disabled={!count || !accountId} onClick={move}>
        Move
      </Button>
      <Button size="small" color="error" variant="outlined" disabled={!count} onClick={() => setConfirmingDelete(true)}>
        Delete
      </Button>
      {confirmingDelete && (
        <Dialog open onClose={() => setConfirmingDelete(false)}>
          <DialogTitle>Delete {plural(count, "transaction")}?</DialogTitle>
          <DialogContent>
            <DialogContentText>
              The selected {plural(count, "transaction")} will be deleted with their Categories. This can&apos;t be
              undone.
            </DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmingDelete(false)}>Cancel</Button>
            <Button color="error" variant="contained" onClick={remove}>
              Delete {plural(count, "transaction")}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </div>
  );
}

function Filters({
  transactions,
  filter,
  onChange,
}: {
  transactions: TransactionNeedingAttention[];
  filter: AttentionFilter;
  onChange: (filter: AttentionFilter) => void;
}) {
  const accounts = [...new Set(transactions.map((transaction) => transaction.accountName))].sort();
  const countMatching = (narrowed: Partial<AttentionFilter>) =>
    filterTransactionsNeedingAttention(transactions, { ...filter, ...narrowed }).length;

  return (
    <div className={classes.filters}>
      <TextField
        select
        size="small"
        label="Account"
        value={filter.account}
        onChange={(event) => onChange({ ...filter, account: event.target.value })}
        className={classes.selectFilter}
        SelectProps={{ displayEmpty: true }}
        InputLabelProps={{ shrink: true }}
      >
        <MenuItem value="">All</MenuItem>
        {accounts.map((account) => (
          <MenuItem key={account} value={account}>
            {account} ({countMatching({ account })})
          </MenuItem>
        ))}
      </TextField>
      <TextField
        select
        size="small"
        label="Problem"
        value={filter.problem}
        onChange={(event) => onChange({ ...filter, problem: event.target.value as AttentionProblem | "" })}
        className={classes.selectFilter}
        SelectProps={{ displayEmpty: true }}
        InputLabelProps={{ shrink: true }}
      >
        <MenuItem value="">All</MenuItem>
        {ATTENTION_PROBLEMS.map((problem) => (
          <MenuItem key={problem} value={problem}>
            {problem} ({countMatching({ problem })})
          </MenuItem>
        ))}
      </TextField>
      <TextField
        size="small"
        label="Search descriptions"
        value={filter.search}
        onChange={(event) => onChange({ ...filter, search: event.target.value })}
      />
    </div>
  );
}

export default function NeedsAttention({ onChanged }: { onChanged: () => void }) {
  const [filter, setFilter] = useState(NO_ATTENTION_FILTER);
  const [selected, setSelected] = useState<string[]>([]);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [openRecord, setOpenRecord] = useState<string | null>(null);

  const [transactions, setTransactions] = useState(() => listTransactionsNeedingAttention(plenifyService));
  const matching = useMemo(() => filterTransactionsNeedingAttention(transactions, filter), [transactions, filter]);
  const matchingIds = matching.map((transaction) => transaction.id);
  const selectedMatching = selected.filter((id) => matchingIds.includes(id));
  const allSelected = matching.length > 0 && selectedMatching.length === matching.length;

  if (!transactions.length) return null;

  const changeFilter = (next: AttentionFilter) => {
    setFilter(next);
    setShown(PAGE_SIZE);
  };

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((other) => other !== id) : [...current, id]));

  const afterBulkAction = () => {
    setSelected([]);
    setOpenRecord(null);
    const remaining = listTransactionsNeedingAttention(plenifyService);
    setTransactions(remaining);
    setFilter((current) =>
      remaining.some((transaction) => transaction.accountName === current.account)
        ? current
        : { ...current, account: "" }
    );
    onChanged();
  };

  return (
    <section className={classes.section} aria-label="Transactions needing attention">
      <h3>
        {plural(transactions.length, "transaction")} need attention: a valid date, amount, description or type is
        missing. Fix or delete them
      </h3>
      <Filters transactions={transactions} filter={filter} onChange={changeFilter} />
      <BulkActions transactionIds={selectedMatching} onDone={afterBulkAction} />
      <table className={classes.table}>
        <thead>
          <tr>
            <th>
              <Checkbox
                size="small"
                checked={allSelected}
                indeterminate={selectedMatching.length > 0 && !allSelected}
                onChange={() => setSelected(allSelected ? [] : matchingIds)}
                inputProps={{ "aria-label": `Select all ${plural(matching.length, "transaction")}` }}
              />
            </th>
            <th>Date</th>
            <th>Description</th>
            <th>Amount</th>
            <th>Account</th>
            <th>Problems</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {matching.slice(0, shown).map((transaction) => (
            <Fragment key={transaction.id}>
              <tr>
                <td>
                  <Checkbox
                    size="small"
                    checked={selected.includes(transaction.id)}
                    onChange={() => toggle(transaction.id)}
                    inputProps={{ "aria-label": `Select ${descriptionText(transaction)}` }}
                  />
                </td>
                <td>{dateText(transaction)}</td>
                <td>{descriptionText(transaction)}</td>
                <td className={classes.amount}><StoredAmount cells={transaction.cells} /></td>
                <td>{transaction.accountName}</td>
                <td>
                  {transaction.problems.map((problem) => (
                    <Chip key={problem} size="small" color="error" variant="outlined" label={problem} className={classes.problem} />
                  ))}
                </td>
                <td>
                  <Button
                    size="small"
                    onClick={() => setOpenRecord(openRecord === transaction.id ? null : transaction.id)}
                  >
                    {openRecord === transaction.id ? "Hide stored record" : "Stored record"}
                  </Button>
                </td>
              </tr>
              {openRecord === transaction.id && (
                <tr>
                  <td colSpan={7}>
                    <StoredRecord transaction={transaction} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className={classes.muted}>
        Showing {Math.min(shown, matching.length)} of {matching.length}
      </div>
      {shown < matching.length && (
        <Button size="small" onClick={() => setShown((current) => current + PAGE_SIZE)}>
          Show more
        </Button>
      )}
    </section>
  );
}
