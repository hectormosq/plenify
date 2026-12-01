import { Transaction, TransactionType } from "@app/models/transaction";
import { currency } from "@app/models/currencies";
import { BankTransaction, UNCATEGORIZED_ID } from "./types";

/**
 * Maps a bank row to the existing `Transaction` model so the existing
 * (pure) OverviewService can be reused read-only.
 */
export function toTransaction(row: BankTransaction): Transaction {
  return {
    id: row.id,
    account: row.accountId,
    transactionType: row.amount < 0 ? TransactionType.EXPENSE : TransactionType.INCOME,
    date: new Date(row.date),
    description: row.counterparty && !row.description.includes(row.counterparty)
      ? `${row.description} · ${row.counterparty}`
      : row.description,
    amount: Math.abs(row.amount),
    currency: row.currency as currency,
    tags: [row.categoryId || UNCATEGORIZED_ID],
    createdTs: row.importedAt,
  };
}
