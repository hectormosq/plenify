/**
 * Provider-agnostic banking types. Every bank provider adapter (Enable Banking,
 * mock, later Plaid…) maps its own payloads into these shapes, so the routes and
 * the client never depend on a specific provider.
 */

export interface Institution {
  /** Provider-specific identifier, unique within the provider + country. */
  name: string;
  country: string;
  logo?: string;
  /** Longest consent the bank accepts, in seconds. */
  maxConsentSeconds?: number;
}

export type BankAccountKind = "Current" | "Card" | "Savings";

export interface BankAccount {
  /**
   * Stable account id: the browser keys transactions and its sync cursor on it.
   * It is the provider account id from the first connection to this bank.
   */
  id: string;
  /**
   * Provider account id to fetch with, when it differs from `id` (a reconnect
   * created a new session and the provider issued new account ids).
   */
  providerAccountId?: string;
  matchKey?: string;
  connectionId: string;
  name: string;
  /** Masked IBAN (last 4 digits visible) — never the full number. */
  ibanMasked?: string;
  currency: string;
  institution: string;
  kind?: BankAccountKind;
}

export type TransactionStatus = "booked" | "pending";

export interface NormalizedTransaction {
  /** Stable per account. Used to dedupe across overlapping syncs. */
  externalId: string;
  accountId: string;
  /** YYYY-MM-DD */
  bookingDate: string;
  valueDate?: string;
  /** Signed: negative = money out, positive = money in. */
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  status: TransactionStatus;
}

export interface Connection {
  id: string;
  provider: string;
  sessionId: string;
  owner: string;
  institution: Institution;
  accounts: BankAccount[];
  validUntil: string;
  createdAt: string;
}

export type PublicConnection = Omit<Connection, "sessionId" | "owner">;

export interface SyncAccountRequest {
  id: string;
  since?: string;
}

export type SyncErrorKind = "invalid_token" | "needs_renewal" | "rate_limited" | "other";

export interface SyncError {
  connectionId?: string;
  accountId?: string;
  kind: SyncErrorKind;
  message: string;
}

export interface AccountSyncResult {
  connectionId: string;
  accountId: string;
  transactions: NormalizedTransaction[];
  complete: boolean;
}

export interface StartAuthResult {
  url: string;
}

export interface CompletedAuth {
  sessionId: string;
  validUntil: string;
  accounts: Omit<BankAccount, "connectionId">[];
}
