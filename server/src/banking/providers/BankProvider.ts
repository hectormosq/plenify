import {
  CompletedAuth,
  Institution,
  NormalizedTransaction,
  StartAuthResult,
} from "../types.js";

/**
 * Adapter interface every bank data provider implements.
 * Adding Plaid (or another aggregator) means writing one more class like this.
 */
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

  /** Booked transactions for one account from `dateFrom` (YYYY-MM-DD) onwards. */
  fetchTransactions(
    accountId: string,
    dateFrom: string
  ): Promise<NormalizedTransaction[]>;

  /** Revokes the consent at the provider. Should not throw if already gone. */
  revoke(sessionId: string): Promise<void>;
}
