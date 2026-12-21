"use client";

import { ReactNode } from "react";
import Notice from "../Notice/Notice";
import { usePlenifyState } from "@app/hooks/usePlenifyState";
import { DataOperation } from "@app/machines";
import classes from "./DataOperationFailure.module.scss";

export const SETUP_FAILURE_MESSAGE = "Couldn't load your data. Check your connection and reload the page.";

export const APP_FAILURE_MESSAGES: Partial<Record<DataOperation, string>> = {
  setActiveDates: "Couldn't show that month. Reload the page and try again.",
  getTransactions: "Couldn't load your Transactions. Reload the page.",
  getCategories: "Couldn't load your Categories. Reload the page.",
  deleteTransaction: "The Transaction wasn't deleted. Open it and try again.",
  reset: "Your data wasn't fully deleted. Reload the page to see what's left, then try again.",
  resetCategories: "Your Categories weren't reset. Check your connection and try again.",
};

export default function DataOperationFailure({ children }: { children: ReactNode }) {
  const { failedOperation, dismissFailure } = usePlenifyState();

  if (failedOperation === "setup") {
    return <Notice tone="error">{SETUP_FAILURE_MESSAGE}</Notice>;
  }

  const message = failedOperation && APP_FAILURE_MESSAGES[failedOperation];
  return (
    <>
      {message && (
        <Notice tone="error" className={classes.banner}>
          {message}
          <button type="button" className={classes.dismiss} onClick={dismissFailure}>
            Dismiss
          </button>
        </Notice>
      )}
      {children}
    </>
  );
}
