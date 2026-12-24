import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { descriptionMatches } from "../models/transaction";
import { AttentionProblem, StoredTransaction, storedTransactionsWhere } from "./storedTransactions";

export interface AttentionFilter {
  account: string;
  problem: AttentionProblem | "";
  search: string;
}

export const NO_ATTENTION_FILTER: AttentionFilter = { account: "", problem: "", search: "" };

export const listTransactionsNeedingAttention = (service: PlenifyService): StoredTransaction[] =>
  storedTransactionsWhere(service, ({ cells, problems }) => cells.sample !== true && problems.length > 0).sort(
    (a, b) =>
      a.accountName.localeCompare(b.accountName) || Number(a.cells.createdTs ?? 0) - Number(b.cells.createdTs ?? 0)
  );

export const filterTransactionsNeedingAttention = (
  transactions: StoredTransaction[],
  { account, problem, search }: AttentionFilter
) =>
  transactions.filter(
    (transaction) =>
      (!account || transaction.accountName === account) &&
      (!problem || transaction.problems.includes(problem)) &&
      descriptionMatches(String(transaction.cells.description ?? ""), search)
  );

export function setTransactionsDate(service: PlenifyService, transactionIds: string[], date: Date) {
  if (Number.isNaN(date.getTime())) return 0;
  service.store.transaction(() => {
    for (const transactionId of transactionIds) {
      if (service.store.hasRow(Tables.transactions, transactionId)) {
        service.store.setCell(Tables.transactions, transactionId, "date", date.getTime());
      }
    }
    service.updateLastUpdated();
  });
  return transactionIds.length;
}

export function moveTransactionsToAccount(service: PlenifyService, transactionIds: string[], accountId: string) {
  if (!service.store.hasRow(Tables.accounts, accountId)) return 0;
  let moved = 0;
  service.store.transaction(() => {
    for (const transactionId of transactionIds) {
      if (service.moveTransactionToAccount(transactionId, accountId)) moved++;
    }
  });
  return moved;
}

export function deleteTransactions(service: PlenifyService, transactionIds: string[]) {
  service.store.transaction(() => {
    for (const transactionId of transactionIds) service.deleteTransaction(transactionId);
  });
  return transactionIds.length;
}
