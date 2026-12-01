"use client";

/**
 * Bank-data version of /overview. The aggregation is the existing, pure
 * OverviewService (imported read-only); the markup is copied from
 * app/overview/page.tsx because that page is wired to the main XState machine.
 */
import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { IconButton } from "@mui/material";
import { ArrowLeftIcon, ArrowRightIcon } from "@mui/x-date-pickers";
import Loader from "@app/components/loader";
import GrandTotalCard from "@app/components/Card/GrandTotalCard";
import OverviewService from "@app/services/overview";
import { Formats } from "@app/services/formats";
import {
  hashItem,
  TotalsByYearMonth,
  Transaction,
  TransactionMonthDetails,
  YearMonthRecord,
} from "@app/models/transaction";
import { Categories } from "@app/models/categories";
import pageClasses from "@app/overview/page.module.scss";
import { useBankData } from "../lib/BankDataContext";
import { toTransaction } from "../lib/toTransaction";
import BankCategoryTag from "../components/BankCategoryTag";
import classes from "../bank.module.scss";

export default function BankOverviewPage() {
  const { ready, transactions, categories } = useBankData();
  const currentYear = dayjs().year();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [openDetails, setOpenDetails] = useState<Record<string, boolean>>({});

  // Months elapsed in the selected year (12 for past years).
  const monthsCount = selectedYear === currentYear ? dayjs().month() + 1 : 12;

  const overview = useMemo(() => {
    const start = dayjs().year(selectedYear).startOf("year").valueOf();
    const end = dayjs().year(selectedYear).endOf("year").valueOf();
    const yearTx = transactions
      .filter((t) => t.date >= start && t.date <= end)
      .map(toTransaction);
    return new OverviewService(yearTx);
  }, [transactions, selectedYear]);

  if (!ready) return <Loader />;

  const transactionsByMonth = overview.getTransactionsByMonth();
  const byCategory = overview.getTransactionsByCategoryAndMonth();
  const toggle = (setter: typeof setOpenGroups) => (id: string) =>
    setter((prev) => ({ ...prev, [id]: !prev[id] }));

  const ctx: RowContext = {
    year: selectedYear,
    categories,
    monthsCount,
    openGroups,
    toggleGroup: toggle(setOpenGroups),
    openDetails,
    toggleDetails: toggle(setOpenDetails),
  };

  return (
    <div>
      <div className={pageClasses.yearSelector}>
        <h1>Bank overview for</h1>
        <IconButton onClick={() => setSelectedYear((y) => y - 1)} aria-label="previous year">
          <ArrowLeftIcon />
        </IconButton>
        <h1>{selectedYear}</h1>
        <IconButton
          onClick={() => setSelectedYear((y) => Math.min(y + 1, currentYear))}
          disabled={selectedYear >= currentYear}
          aria-label="next year"
        >
          <ArrowRightIcon />
        </IconButton>
      </div>

      <h2 className={pageClasses.subHeading}>Yearly Summary</h2>
      <div className={pageClasses.summary}>
        <GrandTotalCard title="Total Income" description={Formats.amount(overview.getTotalIncome())} />
        <GrandTotalCard title="Total Expense" description={Formats.amount(overview.getTotalExpense())} />
      </div>

      <h2 className={pageClasses.subHeading}>Monthly Breakdown</h2>
      {Object.keys(byCategory).length === 0 ? (
        <div className={`${classes.card} ${classes.empty}`}>No bank transactions in {selectedYear}.</div>
      ) : (
        <div className={pageClasses.tableContainer}>
          <table className={pageClasses.table}>
            <thead>
              <tr>
                <th className={pageClasses.table__fixed}>Category</th>
                {Array.from({ length: 12 }, (_, i) => (
                  <th className={pageClasses.table__fixed} key={i}>
                    <div>{dayjs().month(i).format("MMM")}</div>
                  </th>
                ))}
                <th>Total YTD</th>
                <th>Avg YTD</th>
                <th>Avg / 12</th>
              </tr>
            </thead>
            <tfoot>
              {(
                [
                  ["Total Income", "totalIncome"],
                  ["Total Expense", "totalExpense"],
                  ["Total", "total"],
                ] as const
              ).map(([label, field]) => (
                <tr key={field}>
                  <td className={pageClasses.table__fixed}>{label}</td>
                  {Array.from({ length: 12 }, (_, i) => {
                    const key = `${selectedYear}${dayjs().month(i).format("MM")}`;
                    const total = transactionsByMonth[key]?.[field] || 0;
                    const cls =
                      field === "total" ? (total >= 0 ? pageClasses.positive : pageClasses.negative) : "";
                    return (
                      <td key={key}>
                        <span className={cls}>{total !== 0 ? Formats.amount(total) : ""}</span>
                      </td>
                    );
                  })}
                  {totalColumns(sumField(transactionsByMonth, field), monthsCount)}
                </tr>
              ))}
            </tfoot>
            {Object.keys(byCategory).map((categoryKey) => (
              <tbody key={categoryKey} role="rowgroup">
                <RecursiveRow categoryKey={categoryKey} transaction={byCategory[categoryKey]} ctx={ctx} />
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}

interface RowContext {
  year: number;
  categories: Categories;
  monthsCount: number;
  openGroups: Record<string, boolean>;
  toggleGroup: (id: string) => void;
  openDetails: Record<string, boolean>;
  toggleDetails: (id: string) => void;
}

function sumField(byMonth: TotalsByYearMonth, field: "total" | "totalExpense" | "totalIncome") {
  return Object.values(byMonth).reduce((acc, m) => acc + (m[field] || 0), 0);
}

function sumCategory(month: YearMonthRecord) {
  return Object.values(month).reduce((acc, m) => acc + (m.amount || 0), 0);
}

function totalColumns(total: number, monthsCount: number) {
  return (
    <>
      <td className={pageClasses.overviewColumn}>{Formats.amount(total)}</td>
      <td className={pageClasses.overviewColumn}>{Formats.amount(total / monthsCount)}</td>
      <td className={pageClasses.overviewColumn}>{Formats.amount(total / 12)}</td>
    </>
  );
}

function RecursiveRow({
  categoryKey,
  transaction,
  ctx,
  parentPath = "",
  depth = 0,
}: {
  categoryKey: string;
  transaction: TransactionMonthDetails;
  ctx: RowContext;
  parentPath?: string;
  depth?: number;
}) {
  const rowKey = parentPath ? `${parentPath}-${categoryKey}` : categoryKey;
  const children = transaction.children ?? {};
  return (
    <>
      <tr
        onClick={() => ctx.toggleGroup(rowKey)}
        className={`${pageClasses.overviewRow} ${depth === 0 ? pageClasses.groupHeader : ""}`}
        style={{
          cursor: "pointer",
          backgroundColor:
            depth > 0 ? `color-mix(in srgb, var(--componentBackground), white ${depth * 4}%)` : undefined,
        }}
      >
        <td className={pageClasses.table__fixed} style={{ paddingLeft: `${depth * 15 + 10}px` }}>
          <BankCategoryTag id={categoryKey} categories={ctx.categories} />
        </td>
        {Array.from({ length: 12 }, (_, colId) => {
          const key = `${ctx.year}${dayjs().month(colId).format("MM")}`;
          const cell: hashItem | undefined = transaction.month?.[key];
          const colKey = `${rowKey}-${colId}`;
          const expanded = ctx.openDetails[colKey];
          return (
            <td
              key={colKey}
              className={`${pageClasses.overviewColumn} ${expanded ? pageClasses.overviewColumn__expanded : ""}`}
            >
              <span
                className={pageClasses.transactionAmount}
                onClick={(e) => {
                  ctx.toggleDetails(colKey);
                  e.stopPropagation();
                }}
              >
                {cell ? Formats.amount(cell.amount) : ""}
              </span>
              {expanded && cell && (
                <div className={pageClasses.transactionDetails}>
                  <DetailList transactions={cell.transactionsByType.ALL} />
                </div>
              )}
            </td>
          );
        })}
        {totalColumns(sumCategory(transaction.month), ctx.monthsCount)}
      </tr>
      {ctx.openGroups[rowKey] &&
        Object.keys(children).map((childKey) => (
          <RecursiveRow
            key={`${rowKey}-${childKey}`}
            categoryKey={childKey}
            transaction={children[childKey]}
            ctx={ctx}
            parentPath={rowKey}
            depth={depth + 1}
          />
        ))}
    </>
  );
}

/** Read-only detail list (the existing CompactTransactionList links to the CSV editor). */
function DetailList({ transactions }: { transactions: Transaction[] }) {
  return (
    <ul style={{ textAlign: "left", fontSize: 12, minWidth: 220 }}>
      {transactions.map((t) => (
        <li key={t.id} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
          <span>
            {dayjs(t.date).format("DD/MM")} {t.description}
          </span>
          <span className={t.transactionType === "INCOME" ? classes.positive : classes.negative}>
            {Formats.amount(t.amount)}
          </span>
        </li>
      ))}
    </ul>
  );
}
