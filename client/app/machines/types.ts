import { Categories } from "../models/categories";
import { Transaction, TransactionByType, TransactionChanges } from "../models/transaction";
import type { BankSyncSummary, ChosenBankAccounts, ReenabledBankSource } from "../bank/lib/syncBanks";

export interface WithDefaultControllerState {
  transactions?: TransactionByType;
  currentTransaction?: Transaction;
  categories?: Categories;
  activeFromDate?: string;
  activeToDate?: string;
  selectedTransactionId?: string;
  bankSync?: BankSyncSummary;
  bankSyncAgain?: boolean;
  bankDataVersion?: number;
  shownBankDataVersion?: number;
  failedOperation?: DataOperation;
}

export type DataOperation =
  | "setup"
  | "setActiveDates"
  | "getTransactions"
  | "getCategories"
  | "getTransaction"
  | "addTransaction"
  | "updateTransaction"
  | "deleteTransaction"
  | "reset"
  | "resetCategories";

export interface WithCategories {
  categories: Categories;
}

export interface WithTransactions {
  transactions: TransactionByType;
}

export interface WithActiveDateRange {
  activeFromDate: string;
  activeToDate: string;
}

export interface WithSelectedTransaction {
  currentTransaction?: Transaction;
}

export type DefaultContext = WithDefaultControllerState;

export type ControllerTypeState =
  | {
      value:
        | "initializing"
        | "initialized.transactions.loading"
        | "initialized.categories"
        | "transaction";
      context: WithDefaultControllerState;
    }
  | {
      value: "loaded";
      context: WithDefaultControllerState &
        WithCategories &
        WithTransactions &
        WithActiveDateRange &
        WithSelectedTransaction;
    };

export type ControllerContext = ControllerTypeState["context"];

export type SelectTransactionEvent = {
  type: "GET_TRANSACTION";
  transactionId: string;
};
export type DeleteTransactionEvent =
  | {
      type: "DELETE_TRANSACTION";
    }
  | {
      type: "CONFIRM_DELETE";
      transactionId: string;
    }
  | { type: "CANCEL_DELETE" };
export type AddTransactionEvent = { type: "ADD_TRANSACTION"; transaction: Transaction };
export type UpdateTransactionEvent = { type: "UPDATE_TRANSACTION"; changes: TransactionChanges };

export type ActiveDateEvent = { type: "SET_ACTIVE_DATE"; activeDate?: string };

export function isActiveDateEvent(
  event: ControllerEvent
): event is ActiveDateEvent {
  return event.type === "SET_ACTIVE_DATE";
}

export function isSelectTransactionEvent(
  event: ControllerEvent
): event is SelectTransactionEvent {
  return event.type === "GET_TRANSACTION";
}

export type ControllerEvent =
  | SelectTransactionEvent
  | DeleteTransactionEvent
  | AddTransactionEvent
  | UpdateTransactionEvent
  | {
      type: "RESET";
    }
  | {
      type: "RESET_CATEGORIES";
    }
  | ActiveDateEvent
  | {
      type: "EXIT_TRANSACTION";
    }
  | {
      type: "SYNC_BANKS";
    }
  | { type: "STORE_READY" }
  | { type: "DISMISS_FAILURE" }
  | ({ type: "BANK_ACCOUNTS_CHOSEN" } & ChosenBankAccounts)
  | ({ type: "BANK_SOURCE_REENABLED" } & ReenabledBankSource)
  | { type: "BANK_CONNECTION_REMOVED"; connectionId: string };
