"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TextField } from "@mui/material";
import Loader from "../components/loader";
import TransactionList from "../components/transactions/transaction-list";
import { MATCHES_TO_REVIEW_FILTER } from "../components/transactions/matchRoutes";
import MatchesToReviewCount from "../components/transactions/MatchesToReviewCount";
import { usePlenifyState } from "../hooks/usePlenifyState";
import { MonthSelector } from "../components/date/MonthSelector";
import dayjs, { Dayjs } from "dayjs";
import dashboardClasses from "../dashboard/dashboard.module.css";
import { descriptionMatches, Transaction } from "../models/transaction";
import NeedsAttention from "./NeedsAttention";
import TransfersWithoutSide from "./TransfersWithoutSide";
import MatchesToReview, { MatchDecision } from "./MatchesToReview";
import classes from "./page.module.scss";

const matchingDescription = (transactions: Transaction[], search: string) =>
  transactions.filter((transaction) => descriptionMatches(transaction.description, search));

function TransactionListContent() {
  const { loading, storeReady, transactions, setActiveDate, activeFromDate } = usePlenifyState();
  const [search, setSearch] = useState("");
  const params = useSearchParams();
  const reviewingMatches = params.get("filter") === MATCHES_TO_REVIEW_FILTER;
  const openMatch = params.get("match");

  const handleSetActiveDate = (date: Dayjs) => {
    setActiveDate(date.toString());
  };

  const reloadMonth = () => {
    if (activeFromDate) setActiveDate(activeFromDate);
  };

  if (reviewingMatches) {
    return (
      <div className={`${dashboardClasses.dashboardContainer} ${classes.page}`}>
        <Link href="/transaction-list">Show all transactions</Link>
        {storeReady ? <MatchesToReview onChanged={reloadMonth} /> : <Loader />}
      </div>
    );
  }

  return (
    <div className={`${dashboardClasses.dashboardContainer} ${classes.page}`}>
      {storeReady && openMatch && <MatchDecision key={openMatch} transactionId={openMatch} onChanged={reloadMonth} />}
      {loading ? (
        <Loader />
      ) : (
        <>
          <MonthSelector value={dayjs(activeFromDate)} onChange={handleSetActiveDate} />
          {storeReady && <MatchesToReviewCount />}
          <TextField
            size="small"
            label="Search descriptions"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <TransactionList transactionList={matchingDescription(transactions.ALL, search)} />
        </>
      )}
      {storeReady && <TransfersWithoutSide onChanged={reloadMonth} />}
      {storeReady && <NeedsAttention onChanged={reloadMonth} />}
    </div>
  );
}

export default function TransactionListPage() {
  return (
    <Suspense fallback={<Loader />}>
      <TransactionListContent />
    </Suspense>
  );
}
