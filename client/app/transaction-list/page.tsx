"use client";

import { useState } from "react";
import { TextField } from "@mui/material";
import Loader from "../components/loader";
import TransactionList from "../components/transactions/transaction-list";
import { usePlenifyState } from "../hooks/usePlenifyState";
import { MonthSelector } from "../components/date/MonthSelector";
import dayjs, { Dayjs } from "dayjs";
import dashboardClasses from "../dashboard/dashboard.module.css";
import { descriptionMatches, Transaction } from "../models/transaction";
import NeedsAttention from "./NeedsAttention";
import classes from "./page.module.scss";

const matchingDescription = (transactions: Transaction[], search: string) =>
  transactions.filter((transaction) => descriptionMatches(transaction.description, search));

export default function TransactionListPage() {
  const { loading, storeReady, transactions, setActiveDate, activeFromDate } = usePlenifyState();
  const [search, setSearch] = useState("");

  const handleSetActiveDate = (date: Dayjs) => {
    setActiveDate(date.toString());
  };

  const reloadMonth = () => {
    if (activeFromDate) setActiveDate(activeFromDate);
  };

  return (
    <div className={`${dashboardClasses.dashboardContainer} ${classes.page}`}>
      {loading ? (
        <Loader />
      ) : (
        <>
          <MonthSelector value={dayjs(activeFromDate)} onChange={handleSetActiveDate} />
          <TextField
            size="small"
            label="Search descriptions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <TransactionList transactionList={matchingDescription(transactions.ALL, search)} />
        </>
      )}
      {storeReady && <NeedsAttention onChanged={reloadMonth} />}
    </div>
  );
}
