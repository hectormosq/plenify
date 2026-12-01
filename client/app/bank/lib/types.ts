/**
 * Mirrors server/src/banking/types.ts (the wire format of /api/bank/*).
 * Duplicated on purpose for the MVP; a shared package can come with the refactor.
 */
export interface Institution {
  name: string;
  country: string;
  logo?: string;
  maxConsentSeconds?: number;
}

export interface BankAccount {
  id: string;
  connectionId: string;
  name: string;
  ibanMasked?: string;
  currency: string;
  institution: string;
}

export interface NormalizedTransaction {
  externalId: string;
  accountId: string;
  bookingDate: string;
  valueDate?: string;
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  status: "booked" | "pending";
}

export interface PublicConnection {
  id: string;
  provider: string;
  institution: Institution;
  accounts: BankAccount[];
  validUntil: string;
  createdAt: string;
}

export interface SyncError {
  accountId: string;
  connectionId: string;
  message: string;
}

/** One stored row in the bank dataset (TinyBase `transactions` table). */
export interface BankTransactionRow {
  source: string;
  accountId: string;
  externalId: string;
  /** Booking date as epoch ms (local midnight), for sorting/range queries. */
  date: number;
  bookingDate: string;
  /** Signed: negative = money out. */
  amount: number;
  currency: string;
  description: string;
  counterparty: string;
  /** "" = uncategorized */
  categoryId: string;
  categorySource: "" | "rule" | "manual";
  importedAt: number;
}

export type BankTransaction = BankTransactionRow & { id: string };

export const UNCATEGORIZED_ID = "__uncategorized__";
