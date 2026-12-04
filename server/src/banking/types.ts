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
  /**
   * Provider's account fingerprint that stays the same across sessions
   * (Enable Banking `identification_hash`). An opaque hash, never the IBAN:
   * the browser uses it to re-attach accounts after a restore.
   */
  matchKey?: string;
  connectionId: string;
  name: string;
  /** Masked IBAN (last 4 digits visible) — never the full number. */
  ibanMasked?: string;
  currency: string;
  institution: string;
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

/** What a connection token seals. The server never stores it. */
export interface Connection {
  id: string;
  provider: string;
  /** Provider session / item id. Only ever inside the sealed token. */
  sessionId: string;
  /** Google `sub` (or Guest id) of the user who connected; checked on every use. */
  owner: string;
  institution: Institution;
  accounts: BankAccount[];
  validUntil: string;
  createdAt: string;
}

/** What the API exposes about a connection (no session id, no owner). */
export type PublicConnection = Omit<Connection, "sessionId" | "owner">;

/** A connection's account the browser asks to sync, with its cursor. */
export interface SyncAccountRequest {
  id: string;
  /** Latest booking date from a complete response (YYYY-MM-DD). */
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
  /** False when the provider still had more pages; the cursor must not move. */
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
