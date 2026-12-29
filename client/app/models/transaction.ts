import { currency } from "./currencies";

export enum TransactionType {
  INCOME = "INCOME",
  EXPENSE = "EXPENSE",
}

export enum TransactionMark {
  EXCLUDED = "EXCLUDED",
  TRANSFER = "TRANSFER",
}

export const NO_MARK = "";

export type MarkChoice = TransactionMark | typeof NO_MARK;

export enum UtilsType {
  ALL = "ALL",
}

export type TransactionByType = Record<
  TransactionType | UtilsType.ALL,
  Transaction[]
>;
export enum MatchMark {
  POSSIBLE_MATCH = "possibleMatch",
  MATCHED_AUTOMATICALLY = "matchedAutomatically",
  POSSIBLE_GAP_OR_DUPLICATE = "possibleGapOrDuplicate",
}

export interface Transaction {
  id?: string;
  accountId?: string;
  sample?: boolean;
  transactionType: TransactionType;
  date: Date;
  description: string;
  notes?: string;
  amount: number;
  currency?: currency;
  tags: string[];
  createdTs?: number;
  mark?: TransactionMark;
  matchMarks?: MatchMark[];
}

export type TransactionChanges = { id: string } & Partial<
  Omit<Transaction, "id" | "sample" | "createdTs" | "mark" | "matchMarks">
> & { mark?: MarkChoice };

export const isValidDate = (date: Date) => !Number.isNaN(date.getTime());

export const signedAmount = (amount: number, transactionType: TransactionType | string) =>
  transactionType === TransactionType.EXPENSE ? -Math.abs(amount) : amount;

export const transactionTypeOf = (signed: number) => (signed < 0 ? TransactionType.EXPENSE : TransactionType.INCOME);

export const isTransactionType =(value: unknown): value is TransactionType =>
  Object.values<unknown>(TransactionType).includes(value);

export const isTransactionMark = (value: unknown): value is TransactionMark =>
  Object.values<unknown>(TransactionMark).includes(value);

export const countedTransactions = (transactions: Transaction[]) => transactions.filter(({ mark }) => !mark);

export const descriptionText = (description: unknown) => String(description ?? "").trim() || "No description";

const searchableText = (text: string) =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/gu, " ").trim().toLocaleLowerCase();

export const descriptionMatches = (description: string, search: string) =>
  searchableText(description).includes(searchableText(search));

export type TransactionDefaultForm = Omit<Transaction, "amount"> & {
  amount: number | null;
};

export type hashItem = {
  categoryKey: string;
  amount: number;
  children: Record<string, hashItem>;
  transactionsByType: TransactionByType;
  parent?: hashItem;
};
export type hashByCategory = Record<string, hashItem>;
export interface TransactionsByMonth {
  hashByCategory: hashByCategory;
  total: number;
  totalExpense: number;
  totalIncome: number;
}
export type categoryKey = string;
export type YearMontkKey = string; // e.g., "202510" for October 2025
export type YearMonthRecord = Record<YearMontkKey, hashItem>;
export type TotalsByYearMonth = Record<string, TransactionsByMonth>
export interface TransactionMonthDetails {
  month: YearMonthRecord;
  children: TransactionsByCategoryAndMonth;
}
export type TransactionsByCategoryAndMonth = Record<
  categoryKey,
  TransactionMonthDetails
>;
