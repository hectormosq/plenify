import { TransactionType } from "@app/models/transaction";

export const TYPE_TEXT: Record<TransactionType, string> = {
  [TransactionType.INCOME]: "Income",
  [TransactionType.EXPENSE]: "Expense",
};
