import type PlenifyService from "./plenify";
import { Tables } from "./plenify";
import { descriptionMatches, isValidDate, TransactionChanges } from "../models/transaction";
import { asOneAction } from "./changeHistory";
import { editTransactionByUser } from "./userEdits";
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

function editEach(service: PlenifyService, transactionIds: string[], changes: Omit<TransactionChanges, "id">) {
  const existing = transactionIds.filter((id) => service.store.hasRow(Tables.transactions, id));
  service.store.transaction(() =>
    asOneAction(service, () => existing.forEach((id) => editTransactionByUser(service, { id, ...changes })))
  );
  return existing.length;
}

export const setTransactionsDate = (service: PlenifyService, transactionIds: string[], date: Date) =>
  isValidDate(date) ? editEach(service, transactionIds, { date }) : 0;

export const moveTransactionsToAccount = (service: PlenifyService, transactionIds: string[], accountId: string) =>
  service.store.hasRow(Tables.accounts, accountId) ? editEach(service, transactionIds, { accountId }) : 0;

export function deleteTransactions(service: PlenifyService, transactionIds: string[]) {
  service.store.transaction(() =>
    asOneAction(service, () => transactionIds.forEach((id) => service.deleteTransaction(id)))
  );
  return transactionIds.length;
}
