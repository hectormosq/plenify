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
  /** Provider account id used to fetch transactions. */
  id: string;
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

export interface Connection {
  id: string;
  provider: string;
  /** Provider session / item id. Kept server-side only. */
  sessionId: string;
  institution: Institution;
  accounts: BankAccount[];
  validUntil: string;
  createdAt: string;
}

/** What the API exposes about a connection (no session id). */
export type PublicConnection = Omit<Connection, "sessionId">;

export interface StartAuthResult {
  url: string;
}

export interface CompletedAuth {
  sessionId: string;
  validUntil: string;
  accounts: Omit<BankAccount, "connectionId">[];
}
