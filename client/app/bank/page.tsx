"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import dayjs from "dayjs";
import { Button, MenuItem, Select, TextField } from "@mui/material";
import Loader from "@app/components/loader";
import { Formats } from "@app/services/formats";
import { useBankData } from "./lib/BankDataContext";
import { normalizeText } from "./lib/categorize";
import { UNCATEGORIZED_ID } from "./lib/types";
import classes from "./bank.module.scss";

const PAGE_SIZE = 200;
const ALL = "__all__";

export default function BankTransactionsPage() {
  const { ready, transactions, accounts, categories, setCategory, syncing } = useBankData();
  const [query, setQuery] = useState("");
  const [accountId, setAccountId] = useState(ALL);
  const [categoryId, setCategoryId] = useState(ALL);
  const [month, setMonth] = useState(""); // YYYY-MM
  const [limit, setLimit] = useState(PAGE_SIZE);

  const accountById = useMemo(
    () => Object.fromEntries(accounts.map((a) => [a.id, a])),
    [accounts]
  );
  const sortedCategories = useMemo(
    () =>
      Object.entries(categories)
        .filter(([, c]) => c.name !== "default")
        .sort(([, a], [, b]) => a.name.localeCompare(b.name)),
    [categories]
  );

  const filtered = useMemo(() => {
    const q = normalizeText(query);
    return transactions.filter((t) => {
      if (accountId !== ALL && t.accountId !== accountId) return false;
      if (categoryId === UNCATEGORIZED_ID && t.categoryId) return false;
      if (categoryId !== ALL && categoryId !== UNCATEGORIZED_ID && t.categoryId !== categoryId) return false;
      if (month && !t.bookingDate.startsWith(month)) return false;
      if (q && !normalizeText(`${t.description} ${t.counterparty}`).includes(q)) return false;
      return true;
    });
  }, [transactions, query, accountId, categoryId, month]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, t) => {
          if (t.amount >= 0) acc.in += t.amount;
          else acc.out += -t.amount;
          return acc;
        },
        { in: 0, out: 0 }
      ),
    [filtered]
  );

  if (!ready) return <Loader />;

  if (transactions.length === 0) {
    return (
      <div className={`${classes.card} ${classes.empty}`}>
        {syncing ? (
          <p>Fetching your transactions…</p>
        ) : accounts.length === 0 ? (
          <p>
            No bank connected yet. <Link href="/bank/connections">Connect a bank</Link> to see
            your transactions here.
          </p>
        ) : (
          <p>No transactions yet. Press Refresh to fetch them.</p>
        )}
      </div>
    );
  }

  return (
    <div>
      <h1>Bank transactions</h1>
      <div className={classes.card}>
        <div className={classes.filters}>
          <TextField
            size="small"
            label="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <TextField
            size="small"
            type="month"
            label="Month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <Select size="small" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <MenuItem value={ALL}>All accounts</MenuItem>
            {accounts.map((a) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name} {a.ibanMasked}
              </MenuItem>
            ))}
          </Select>
          <Select size="small" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <MenuItem value={ALL}>All categories</MenuItem>
            <MenuItem value={UNCATEGORIZED_ID}>Uncategorized</MenuItem>
            {sortedCategories.map(([id, c]) => (
              <MenuItem key={id} value={id}>
                {c.name}
              </MenuItem>
            ))}
          </Select>
        </div>

        <div className={classes.summaryRow}>
          <span>{filtered.length} transactions</span>
          <span className={classes.positive}>In: {Formats.amount(totals.in)}</span>
          <span className={classes.negative}>Out: {Formats.amount(totals.out)}</span>
          <span>Net: {Formats.amount(totals.in - totals.out)}</span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className={classes.list}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th className={classes.hideMobile}>Account</th>
                <th>Category</th>
                <th className={classes.amountCell}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((t) => {
                const account = accountById[t.accountId];
                return (
                  <tr key={t.id}>
                    <td className={classes.dateCell}>{dayjs(t.date).format("DD MMM YYYY")}</td>
                    <td>
                      <div className={classes.description}>{t.description}</div>
                      {t.counterparty && t.counterparty !== t.description && (
                        <div className={classes.subtext}>{t.counterparty}</div>
                      )}
                    </td>
                    <td className={`${classes.subtext} ${classes.hideMobile}`}>
                      {account ? account.name : "Disconnected account"}
                    </td>
                    <td>
                      <Select
                        size="small"
                        variant="standard"
                        value={t.categoryId || UNCATEGORIZED_ID}
                        onChange={(e) =>
                          setCategory(t.id, e.target.value === UNCATEGORIZED_ID ? "" : e.target.value)
                        }
                        sx={{ minWidth: 140, fontSize: 14 }}
                        title={t.categorySource === "rule" ? "Set automatically by a keyword rule" : undefined}
                      >
                        <MenuItem value={UNCATEGORIZED_ID}>
                          <em>Uncategorized</em>
                        </MenuItem>
                        {sortedCategories.map(([id, c]) => (
                          <MenuItem key={id} value={id}>
                            <span style={{ color: c.color }}>●</span>&nbsp;{c.name}
                          </MenuItem>
                        ))}
                      </Select>
                    </td>
                    <td
                      className={`${classes.amountCell} ${
                        t.amount >= 0 ? classes.positive : classes.negative
                      }`}
                    >
                      {Formats.amount(t.amount)} {t.currency !== "EUR" ? t.currency : "€"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filtered.length > limit && (
          <div style={{ textAlign: "center", marginTop: 12 }}>
            <Button onClick={() => setLimit((l) => l + PAGE_SIZE)}>
              Show more ({filtered.length - limit} left)
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
