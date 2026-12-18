"use client";

import { useState } from "react";
import { TextField } from "@mui/material";
import Loader from "../components/loader";
import TransactionList from "../components/transactions/transaction-list";
import { usePlenifyState } from "../hooks/usePlenifyState";
import { MonthSelector } from "../components/date/MonthSelector";
import dayjs, { Dayjs } from "dayjs";
import classes from "../dashboard/dashboard.module.css";
import { plenifyService } from "../services";
import { descriptionMatches, Transaction } from "../models/transaction";
import { plural } from "../components/accounts/wording";

const matchingDescription = (transactions: Transaction[], search: string) =>
  transactions.filter((transaction) => descriptionMatches(transaction.description, search));

export default function TransactionListPage() {
  const { loading, transactions, setActiveDate, activeFromDate } = usePlenifyState();
  const [search, setSearch] = useState("");
  const transactionsNeedingAttention = loading
    ? []
    : matchingDescription(plenifyService.getTransactionsNeedingAttention(), search);

  const handleSetActiveDate = (date: Dayjs) => {
    setActiveDate(date.toString());
  };

  return (
    <>
      {loading ? (
        <Loader />
      ) : (
        <div className={classes.dashboardContainer}>
          <MonthSelector
            value={dayjs(activeFromDate)}
            onChange={handleSetActiveDate}
          />
          <TextField
            size="small"
            label="Search descriptions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <TransactionList transactionList={matchingDescription(transactions.ALL, search)} />
          {transactionsNeedingAttention.length > 0 && (
            <section>
              <h3>
                {plural(transactionsNeedingAttention.length, "transaction")} need attention: a valid date, amount,
                description or type is missing. Fix or delete them
              </h3>
              <TransactionList transactionList={transactionsNeedingAttention} />
            </section>
          )}
        </div>
      )}
    </>
  );
}
