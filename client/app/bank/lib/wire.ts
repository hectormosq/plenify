/**
 * The wire format of /api/bank/* (mirrors server/src/banking/types.ts).
 */
export interface BankInstitution {
  name: string;
  country: string;
  logo?: string;
  maxConsentSeconds?: number;
}

export interface BankConnectionAccount {
  /** Stable bank account id: a Source is keyed on it. */
  id: string;
  connectionId: string;
  /** The provider's cross-session fingerprint (an opaque hash, never the IBAN). */
  matchKey?: string;
  name: string;
  ibanMasked?: string;
  currency: string;
  institution: string;
}

/** The public view of a Bank connection; its token is kept separately. */
export interface BankConnection {
  id: string;
  provider: string;
  institution: Pick<BankInstitution, "name" | "country">;
  accounts: BankConnectionAccount[];
  validUntil: string;
  createdAt: string;
}

/** One movement as the bank reports it; it becomes a Source record. */
export interface BankEntry {
  /** The bank entry reference: the row's identity within its account. */
  externalId: string;
  accountId: string;
  bookingDate: string;
  valueDate?: string;
  /** Signed: negative = money out. */
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  status: "booked" | "pending";
}

export interface BankSyncRequest {
  connections: { token: string; accounts: { id: string; since?: string }[] }[];
}

export type BankSyncErrorKind = "invalid_token" | "needs_renewal" | "rate_limited" | "other";

export interface BankSyncError {
  connectionId?: string;
  accountId?: string;
  kind: BankSyncErrorKind;
  message: string;
}

export interface BankSyncResponse {
  syncedAt: string;
  accounts: {
    connectionId: string;
    accountId: string;
    transactions: BankEntry[];
    complete: boolean;
  }[];
  errors: BankSyncError[];
}
