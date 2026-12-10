export interface BankInstitution {
  name: string;
  country: string;
  logo?: string;
  maxConsentSeconds?: number;
}

export type BankAccountKind = "Current" | "Card" | "Savings";

export interface BankConnectionAccount {
  id: string;
  connectionId: string;
  matchKey?: string;
  name: string;
  ibanMasked?: string;
  currency: string;
  institution: string;
  kind?: BankAccountKind;
}

export interface BankConnection {
  id: string;
  provider: string;
  institution: Pick<BankInstitution, "name" | "country">;
  accounts: BankConnectionAccount[];
  validUntil: string;
  createdAt: string;
}

export interface BankEntry {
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
