import {
  CompletedAuth,
  Institution,
  NormalizedTransaction,
  StartAuthResult,
  SyncErrorKind,
} from "../types.js";

export interface FetchedTransactions {
  transactions: NormalizedTransaction[];
  complete: boolean;
}

export class BankProviderError extends Error {
  constructor(
    message: string,
    public kind: Extract<SyncErrorKind, "rate_limited" | "needs_renewal" | "other">,
    public partial: NormalizedTransaction[] = []
  ) {
    super(message);
  }
}

/**
 * Adapter interface every bank data provider implements.
 * Adding Plaid (or another aggregator) means writing one more class like this.
 */
/** Headers describing the end user (PSU) who is present, e.g. `Psu-Ip-Address`. */
export type PsuHeaders = Record<string, string>;

export interface BankProvider {
  readonly id: string;

  listInstitutions(country: string): Promise<Institution[]>;

  /** Returns the bank login URL the user must be redirected to. */
  startAuth(params: {
    institution: Pick<Institution, "name" | "country">;
    redirectUrl: string;
    state: string;
    validUntil: Date;
  }): Promise<StartAuthResult>;

  /** Exchanges the code from the bank redirect for a session + accounts. */
  completeAuth(code: string): Promise<CompletedAuth>;

  /**
   * Booked transactions for one account from `dateFrom` (YYYY-MM-DD) onwards.
   * Pass `psu` only when the user triggered the fetch: banks then lift their
   * limit on background fetches (often 4 a day per account).
   * `localAccountId` is the id the returned transactions must carry (and derive
   * fallback ids from); it defaults to `accountId`.
   */
  fetchTransactions(
    accountId: string,
    dateFrom: string,
    psu?: PsuHeaders,
    localAccountId?: string
  ): Promise<FetchedTransactions>;

  /** Revokes the consent at the provider. Should not throw if already gone. */
  revoke(sessionId: string): Promise<void>;
}
