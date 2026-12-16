"use client";

import Loader from "../components/loader";
import TransactionList from "../components/transactions/transaction-list";
import { usePlenifyState } from "../hooks/usePlenifyState";
import { MonthSelector } from "../components/date/MonthSelector";
import dayjs, { Dayjs } from "dayjs";
import classes from "../dashboard/dashboard.module.css";
import { plenifyService } from "../services";

export default function TransactionListPage() {
  const { loading, transactions, setActiveDate, activeFromDate } = usePlenifyState();
  const transactionsWithoutValidDate = loading ? [] : plenifyService.getTransactionsWithoutValidDate();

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
          <TransactionList transactionList={transactions.ALL} />
          {transactionsWithoutValidDate.length > 0 && (
            <section>
              <h3>
                {transactionsWithoutValidDate.length} without a valid date, so in no month: fix their date or delete them
              </h3>
              <TransactionList transactionList={transactionsWithoutValidDate} />
            </section>
          )}
        </div>
      )}
    </>
  );
}
